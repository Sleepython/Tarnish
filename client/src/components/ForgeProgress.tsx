import {useEffect,useState} from 'react'
import type {ProgressState} from '../lib/forge-progress'
import type {ForgeStage} from '../../../server/src/stores/types'
import ForgingLoader from './ForgingLoader'
import {forgeCopy,forgeStepCopy} from '../lib/forge-copy'
export default function ForgeProgress({progress,targetLang}:{progress:ProgressState;targetLang:string}) {
  const [seconds,setSeconds]=useState(0)
  useEffect(()=>{const start=Date.now();const timer=window.setInterval(()=>setSeconds(Math.floor((Date.now()-start)/1000)),1000);return()=>clearInterval(timer)},[])
  const steps:ForgeStage[]=progress.dictionary?['search','select-back','analysis','magic']:['search','analysis','magic']
  const queued=progress.queuedAhead!==undefined
  return <ForgingLoader busy error="" stage={progress.stage}><div className="forge-progress" aria-label={forgeCopy.progressLabel}>
    {queued&&<p className="forge-queue" role="status"><span>{forgeCopy.queuePrefix}</span><span>{progress.queuedAhead}</span><span>{forgeCopy.queueSuffix}</span></p>}
    <ol className="forge-steps">{steps.map(step=><li key={step} aria-current={!queued&&step===progress.stage?'step':undefined} data-complete={progress.completed.includes(step)}>
      <div className="forge-step-line"><span aria-hidden="true">{progress.completed.includes(step)?'✓':'○'}</span><span className="forge-step-copy">{forgeStepCopy(step,progress.stage,progress.completed,queued,progress.dictionary)}</span>
        {progress.completed.includes(step)&&<>
          {step==='search'&&<><span aria-hidden="true">·</span><span>{forgeCopy.searchResult(progress.count??0)}</span></>}
          {step==='select-back'&&<><span aria-hidden="true">·</span><span translate="no" className="notranslate" lang={targetLang==='other'?'und':targetLang}>{progress.back}</span></>}
          {(step==='analysis'||step==='magic')&&<><span aria-hidden="true">·</span><span className="forge-step-result">
          <span>{step==='analysis'?forgeCopy.analysisResult(progress.lost?.length??0):forgeCopy.magicResult}</span>
          <a className="forge-view" href={`#forge-preview-${step}`} aria-label={step==='analysis'?forgeCopy.viewAnalysis:forgeCopy.viewMagic} onClick={event=>{
            event.preventDefault()
            const target=document.getElementById(`forge-preview-${step}`)
            target?.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'})
            target?.focus({preventScroll:true})
          }}>{forgeCopy.view}</a></span></>}
        </>}
      </div>
      {!queued&&step===progress.stage&&!progress.completed.includes(step)&&progress.fallbackStage===step&&<span className="notice forge-step-fallback" role="status">{forgeCopy.retry}</span>}
    </li>)}</ol>
    <p className="forge-wait"><span>{forgeCopy.duration}</span><span aria-hidden="true">·</span><span>{forgeCopy.elapsedPrefix}</span><span data-wait-seconds>{seconds}</span><span>{forgeCopy.elapsedSuffix}</span></p>
  </div></ForgingLoader>
}
