import {isDictionaryCitation,type RetrievedCitation} from './retrievers/types.js'
export function numberEvidence(rows:RetrievedCitation[]) {
  const idMap:Record<string,string>={}
  let n=0
  const citations=rows.map(row=>{
    if(isDictionaryCitation(row))return row
    const id=`z${++n}`;idMap[id]=row.id
    return {...row,id}
  })
  return {citations,idMap}
}
export function restoreCites(raw:any,idMap:Record<string,string>) {
  if(!Array.isArray(raw.lost))return raw
  return {...raw,lost:raw.lost.map((layer:any)=>{
    if(!layer||!Array.isArray(layer.cite))return layer
    return {...layer,cite:layer.cite.map((id:unknown)=>{
      if(typeof id!=='string'||!Object.hasOwn(idMap,id))throw Error('出现未知引用 ID（知乎短编号）')
      return idMap[id]
    })}
  })}
}
