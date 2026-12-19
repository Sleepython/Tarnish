export class ForgeQueueTimeout extends Error {
  constructor() { super('排队已超过 60 秒，请稍后再试。') }
}
export function forgeMaxConcurrent() {
  const value=Number(process.env.FORGE_MAX_CONCURRENT ?? 4)
  return Number.isSafeInteger(value)&&value>0 ? value : 4
}
type Waiting={resolve:(release:()=>void)=>void;reject:(error:Error)=>void;notify?:(ahead:number)=>void;timer:ReturnType<typeof setTimeout>;deadline:number}
// A single process owns all new-forge slots, including both dictionary modes.
// Cache checks happen before acquire; queue time never consumes a daily forge.
export class ForgeQueue {
  private active=0
  private waiting:Waiting[]=[]
  constructor(private limit=forgeMaxConcurrent,private timeoutMs=60_000){}
  acquire(notify?:(ahead:number)=>void):Promise<()=>void> {
    if(this.active<this.limit()&&!this.waiting.length){this.active++;return Promise.resolve(this.releaseOnce())}
    return new Promise((resolve,reject)=>{
      const item:Waiting={resolve,reject,notify,deadline:Date.now()+this.timeoutMs,timer:setTimeout(()=>{
        const i=this.waiting.indexOf(item)
        if(i<0)return
        this.waiting.splice(i,1);reject(new ForgeQueueTimeout());this.update()
      },this.timeoutMs)}
      this.waiting.push(item);this.update()
    })
  }
  private update(){this.waiting.forEach((item,i)=>{
    // Include currently engraving visitors as well as preceding waiting visitors.
    try{item.notify?.(this.active+i)}catch{/* A disconnected listener cannot block the queue. */}
  })}
  private releaseOnce(){let released=false;return()=>{
    if(released)return
    released=true;this.active--
    while(this.waiting.length&&this.active<this.limit()){
      const item=this.waiting.shift()!;clearTimeout(item.timer)
      if(Date.now()>=item.deadline){item.reject(new ForgeQueueTimeout());continue}
      this.active++;item.resolve(this.releaseOnce())
    }
    this.update()
  }}
}
export const forgeQueue=new ForgeQueue()
