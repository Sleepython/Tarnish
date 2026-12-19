import { complete, roundSampling, validateContent, type ModelConfig, type Sampling } from './llm.js'
import { randomUUID } from 'node:crypto'
import { buildMagicMessages, type Message } from './prompt.js'
import { filterMagic } from './two-round.js'
import { lookup, lookupForForge } from './retrievers/dictionary.js'
import { emptyDictionary, compactDictionaryEvidence } from './retrievers/forge-evidence.js'
import { displayCitation, type Lang, type RetrievedCitation } from './retrievers/types.js'
import { ZhihuError } from './zhihu/client.js'
import { selectedBackCards, validateSelectedBack } from './experiments/dictionary-stage4.js'
import { prepareEvidence, stage6Messages, validateStage6, Stage6FormatError, parseJson } from './dictionary-protocol.js'

type Stage='select-back'|'analysis'|'magic'
export type Stage6Round={stage:Stage;attempt:number;model:string;sampling:Sampling;messages:Message[];elapsedMs:number;content?:string;error?:string;validationError?:string}
export function stage6Sampling(){return {analysis:{temperature:0.2},magic:roundSampling().magic}}
export async function evaluateStage6(input:{word:string;source:Lang;target:Lang;citations:RetrievedCitation[]},primary:ModelConfig,fallback:ModelConfig|undefined,
  request=complete,save:(value:any)=>unknown|Promise<unknown>=()=>{},queries={lookup,lookupForForge}, onStage?:(stage:Stage)=>void, client?:import('./zhihu/client.js').ZhihuClient, onProgress?:(event:import('./stores/types.js').ForgeProgress)=>void) {
  const rounds:Stage6Round[]=[],sampling=stage6Sampling(),chain=[primary,...(fallback?[fallback]:[])]
  const runId=randomUUID()

  let selection:any,evidence:any,analysis:any,metadata:any,magic:any,filtering:any
  const snapshot=()=>({word:input.word,source:input.source,target:input.target,selection,evidence,analysis,metadata,magic,filtering,rounds})
  async function stage<T>(name:Stage,messages:Message[],validate:(text:string)=>T){
    onStage?.(name)
    onProgress?.({type:'start',stage:name})
    let last:unknown
    for(const model of chain){
      if(model!==primary)onProgress?.({type:'fallback',stage:name})
      let current=messages
      for(let attempt=1;attempt<=2;attempt++){
        const started=performance.now(),params=name==='magic'?sampling.magic:sampling.analysis
        const row:Stage6Round={stage:name,attempt,model:model.model,sampling:params,messages:current,elapsedMs:0}
        try{
          try{row.content=await request({...model,sampling:params,telemetry:{round:name,fallback:model!==primary,runId}},current,client as never)}catch(error){row.error=error instanceof Error?error.message:'request-failed';throw error}
          let value:T
          try{value=validate(row.content)}catch(error){row.validationError=error instanceof Error?error.message:'validation-failed';throw error}
          return {value,model:model.model}
        }catch(error){
          if(error instanceof ZhihuError&&error.limited)throw error
          if(error instanceof Error&&/HTTP (?:401|402|403|429)\b|insufficient.?quota|invalid.?api.?key/i.test(error.message))throw new ZhihuError('额度或鉴权错误',true)
          last=error
          const format=error instanceof Stage6FormatError || name==='select-back'&&error instanceof Error&&error.constructor.name==='SelectionFormatError'
          if(name!=='magic'&&format&&attempt===1){current=[...messages,{role:'user',content:`${error instanceof Error?error.message:'格式错误'}。请按系统指定结构重新输出完整 JSON，保留全部必填字段。这是唯一一次格式重试。`}];continue}
          break
        }finally{row.elapsedMs=Math.round(performance.now()-started);rounds.push(row);await save({...snapshot(),status:'running'})}
      }
    }
    throw last
  }
  try{
    let dictionary
    try{dictionary=await queries.lookupForForge(input.word,input.source,input.target)}catch{dictionary=emptyDictionary()}
    const sourceCards=compactDictionaryEvidence(dictionary,{preserveExplanations:true}).filter(c=>c.dictionaryRole==='source')
    const selectEvidence=prepareEvidence(input.citations,sourceCards)
    const chosen=await stage('select-back',stage6Messages(input.word,input.source,input.target,selectEvidence,undefined,true),validateSelectedBack)
    onProgress?.({type:'complete',stage:'select-back',back:chosen.value})
    let entry=null
    try{entry=await queries.lookup(chosen.value,input.target)}catch{}
    const prepared=selectedBackCards(dictionary,chosen.value,entry)
    selection={back:chosen.value,model:chosen.model,...prepared,selectEvidence}
    evidence=prepareEvidence(input.citations,prepared.cards,chosen.value)
    const first=await stage('analysis',stage6Messages(input.word,input.source,input.target,evidence,chosen.value),text=>validateStage6(text,input.word,chosen.value,evidence))
    analysis=first.value.analysis;metadata=first.value.metadata
    onProgress?.({type:'complete',stage:'analysis',back:analysis.back,lost:analysis.lost.map(({meaning}:{meaning:string})=>({meaning}))})
    if(!analysis.chosen_lost.length)throw Error('没有尚有意义丢失的合格来源层，停止魔法生成')
    const layers=analysis.chosen_lost.map((index:number)=>({index,meaning:analysis.lost[index].meaning,gap:analysis.lost[index].gap}))
    const second=await stage('magic',buildMagicMessages(input.word,chosen.value,layers),text=>filterMagic(parseJson(text),analysis.chosen_lost))
    magic=second.value.magic;filtering=second.value.filtering
    const citations=[...evidence.zhihu,...evidence.segments].map(displayCitation)
    const checked=validateContent(JSON.stringify({...analysis,magic:magic.magic,selected_lost:magic.selected_lost,usageScenario:magic.candidates[magic.selected].who_needs_it}),input.word,citations)
    if(!checked.valid)throw Error(checked.issues.join('；'))
    if(checked.unknownIds.length)throw Error('结果包含未知引用')
    onProgress?.({type:'complete',stage:'magic',magic:checked.result.magic,usageScenario:checked.result.usageScenario})
    // back_check and warnings are metadata only, never frontend lost fields.
    return {...snapshot(),status:'passed',result:{...checked.result,citations},models:{analysis:first.model,magic:second.model}}
  }catch(error){return {...snapshot(),status:error instanceof ZhihuError&&error.limited?'stopped':'failed',error:error instanceof Error?error.message:'unknown failure'}}
}

// Adapter keeps the formal generation path's fallback, recording and result contract.
export async function dictionaryTwoRound(...args: Parameters<typeof import('./two-round.js').twoRound>) {
  const [config,word,source,target,citations,client,record=()=>{},request=complete,options={}] = args
  const fallback=options.fallbacks?.[0]
  let recorded=0
  const output=await evaluateStage6({word,source,target,citations},config,fallback,request,async snapshot=>{
    for(const round of snapshot.rounds.slice(recorded)) {
      await record({...round,provider:round.model===config.model?config.provider:fallback?.provider??config.provider,
        ...(round.validationError?{error:round.validationError}:{})})
      recorded++
    }
  },{lookup,lookupForForge},options.onStage,client,options.onProgress)
  if(!('result' in output)){
    if(output.status==='stopped')throw new ZhihuError('额度、鉴权或限流错误',true)
    throw Error(output.error||'词典生成失败')
  }
  const models=Object.fromEntries(Object.entries(output.models!).map(([stage,model])=>[stage,{model,
    provider:model===config.model?config.provider:fallback?.provider??config.provider}])) as {
      analysis:{model:string;provider:ModelConfig['provider']};magic:{model:string;provider:ModelConfig['provider']}}
  return {result:output.result!,analysis:output.analysis,magic:output.magic,filtering:output.filtering,models,
    citations:output.result!.citations,metadata:output.metadata}
}
