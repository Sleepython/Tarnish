import type {ForgeProgress,ForgeStage} from '../../../server/src/stores/types'
export type ProgressState={started:boolean;dictionary:boolean;stage:ForgeStage;completed:ForgeStage[];fallbackStage?:ForgeStage;queuedAhead?:number;
  count?:number;back?:string;lost?:{meaning:string}[];magic?:string;usageScenario?:string}
export const initialProgress:ProgressState={started:false,dictionary:false,stage:'search',completed:[]}
const order:ForgeStage[]=['search','select-back','analysis','magic']
export function applyProgress(state:ProgressState,event:ForgeProgress):ProgressState {
  if(event.type==='queued')return {...state,started:true,dictionary:event.dictionary,queuedAhead:event.ahead}
  const stage=order.indexOf(event.stage)>order.indexOf(state.stage)?event.stage:state.stage
  if(event.type==='fallback')return {...state,stage,fallbackStage:event.stage}
  if(event.type==='start')return {...state,started:true,stage,queuedAhead:undefined,
    dictionary:event.dictionary??state.dictionary}
  const next={...state,stage,completed:[...new Set([...state.completed,event.stage])],
    fallbackStage:state.fallbackStage===event.stage?undefined:state.fallbackStage}
  if(event.stage==='search')return {...next,count:event.count}
  if(event.stage==='select-back')return {...next,back:event.back}
  if(event.stage==='analysis')return {...next,back:event.back,lost:event.lost}
  return {...next,magic:event.magic,usageScenario:event.usageScenario}
}
export function validProgress(value:any):value is ForgeProgress {
  if(!value||!order.includes(value.stage))return false
  if(value.type==='queued')return value.stage==='search'&&Number.isInteger(value.ahead)&&value.ahead>=0&&typeof value.dictionary==='boolean'
  if(value.type==='start'||value.type==='fallback')return true
  if(value.type!=='complete')return false
  if(value.stage==='search')return Number.isInteger(value.count)&&value.count>=0
  if(value.stage==='select-back')return typeof value.back==='string'
  if(value.stage==='analysis')return typeof value.back==='string'&&Array.isArray(value.lost)&&value.lost.every((l:any)=>typeof l?.meaning==='string')
  return typeof value.magic==='string'
}
