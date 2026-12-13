// Subagents in the conversation: rows in the timeline, a background-activity bar above the composer, and the
// subagent's own conversation page. States follow the product: started, finished, failed, stopped.
const subAgents={explore:'探索',review:'审查',test:'测试',build:'构建'}
const subVerb={running:'进行中',finished:'已完成',failed:'失败',stopped:'已停止'}
function makeSub(){
 return {
  agents:[
   {id:0,agent:'explore',provider:'Anthropic',model:'Claude Sonnet 4.6',title:'梳理分栏拖动规则',state:'running',note:'正在查看窄窗口下的恢复逻辑',
    task:'找出左右分栏的宽度保存、收起和窄窗恢复逻辑，只读不改。',
    steps:['读取 shell/layout.ts','读取 shell/panel-motion.ts'],
    result:'两侧宽度按服务器和项目分别保存；双击分隔线恢复默认值。'},
   {id:1,agent:'review',inherit:true,title:'检查窄窗口下的恢复',state:'running',note:'正在对照设计稿',
    task:'对照设计稿，检查窗口缩到最窄再放大后两侧栏是否回到原位。',
    steps:['读取设计稿 desktop.html'],result:''},
   {id:2,agent:'test',provider:'OpenAI',model:'GPT-5.4',title:'运行分栏相关用例',state:'finished',duration:42,note:'',
    task:'运行分栏、独立标签和网页批注相关的自动化用例。',
    steps:['运行 bun test 分栏用例','核对失败输出'],
    result:'12 个用例全部通过，没有跳过。'},
   {id:3,agent:'build',provider:'Anthropic',model:'Claude Sonnet 4.6',title:'重新生成客户端',state:'failed',duration:8,note:'',
    task:'接口变更后重新生成客户端类型。',
    steps:['运行 generate'],
    result:'生成失败：找不到 protocol 的输出目录。主对话可以重试，或让构建子代理换目录再跑一次。'}
  ],
  shells:[{id:0,command:'bun test shell/layout',state:'running'}]
 }
}
function subModel(a){
 if(!a.inherit)return {provider:a.provider,name:a.model}
 const main=current().models[current().model]
 return {provider:main.provider,name:main.name}
}
const subModelTag=a=>{
 const m=subModel(a)
 return `<span class="modelTag" title="${esc(m.provider+' '+m.name)}"><bdi>${esc(m.provider)}</bdi> <bdi class="subModelName">${esc(m.name)}</bdi></span>`
}
const subTaskTitle=a=>`<span class="subtaskTitle clip" title="${esc(a.title)}">${esc(a.title)}</span>`
const subRunning=c=>c.sub?c.sub.agents.filter(a=>a.state==='running').length:0
const shellRunning=c=>c.sub?c.sub.shells.filter(s=>s.state==='running').length:0
const subDots='<span class="dots" aria-hidden="true">'+'<i></i>'.repeat(9)+'</span>'
function subMark(a){
 if(a.state==='running')return subDots
 return icon(a.state==='finished'?'check':a.state==='failed'?'info':'x')
}
function subRows(c){
 if(!c.sub?.agents.length)return ''
 return `<div class="subrows" role="list" aria-label="子代理">${c.sub.agents.map(a=>`<button class="subrow ${a.state}" role="listitem" data-do="subopen:${a.id}">
   <span class="mark" role="img" aria-label="${subVerb[a.state]}" title="${subVerb[a.state]}">${subMark(a)}</span>
   <b class="subtaskType">${subAgents[a.agent]}</b>
   ${subModelTag(a)}
   ${subTaskTitle(a)}
   ${a.duration==null?'':`<time class="subDuration" datetime="PT${a.duration}S">${a.duration} 秒</time>`}
   ${icon('next')}</button>`).join('')}</div>`
}
function activityBar(){
 const c=openChat(),d=current()
 if(!c?.sub)return ''
 const n=subRunning(c),m=shellRunning(c)
 if(!n&&!m)return ''
 const label=[n?`${n} 个子代理`:'',m?`${m} 个 Shell`:''].filter(Boolean).join(' · ')
 const open=d.activityOpen
 const running=c.sub.agents.filter(a=>a.state==='running')
 const stopAgent=a=>`<button class="stop" data-do="substop:${a.id}" aria-label="中断子代理：${esc(a.title)}">中断</button>`
 return `<section class="activity ${open?'open':''}" aria-label="后台活动">
  <button class="head" data-do="subtoggle" aria-expanded="${!!open}">${subDots}<span class="fill">${label}</span>${down}</button>
  ${open?`<div class="list">
     ${n?`<div class="label">子代理</div><div class="subActivityRows">${running.map(a=>`<div class="item">
     <button class="open" data-do="subopen:${a.id}">
       <b class="subtaskType">${subAgents[a.agent]}</b>
       ${subModelTag(a)}
       ${subTaskTitle(a)}
     </button>${stopAgent(a)}</div>`).join('')}</div>`:''}
   ${m?`<div class="label">Shell</div>${c.sub.shells.filter(s=>s.state==='running').map(s=>`<div class="item"><span class="open">${icon('terminal')}<code class="clip">${esc(s.command)}</code></span><button class="stop" data-do="shellstop:${s.id}" aria-label="停止 Shell：${esc(s.command)}">停止</button></div>`).join('')}`:''}
  </div>`:''}</section>`
}
function subPage(c,a){
 return `<div class="feed"><div class="chat subchat">
  <div class="subbar"><button class="subback" data-do="subback">${icon('next')}返回主对话</button><span class="fill"></span>
   ${a.state==='running'?`<button class="stop" data-do="substop:${a.id}">中断子代理</button>`:''}</div>
   <div class="submeta status ${a.state}"><span class="mark">${subMark(a)}</span><span>${subVerb[a.state]}</span></div>
  <div class="bubble">${esc(a.task)}</div>
  <div class="answer">${bean}<div>${a.steps.map(s=>`<div class="step">${icon('file')}<span class="clip">${esc(s)}</span></div>`).join('')}
   ${a.state==='running'?`<div class="working">${subDots}<span>${esc(a.note)}</span></div>`:esc(a.result||(a.state==='stopped'?'已按你的要求中断，已完成的步骤保留在上面。':''))}</div></div>
  <p class="subnote">这是${subAgents[a.agent]}子代理的对话，由主对话安排任务。回到主对话继续提问。</p>
 </div></div>`
}
function subCrumbs(d){
 const c=openChat(),a=d.subView!=null&&c?.sub?.agents.find(x=>x.id===d.subView)
 return a?{parent:c.title,title:`${subAgents[a.agent]} · ${a.title}`,agent:a}:null
}
function previewSub(){
 const d=devices[0]
 selected=0
 if(view==='old')view='next'
 let chat=d.chats.find(c=>c.id===(d.previewId??0)&&!d.archived.has(c.id))
 if(!chat){
  const [project,title,q,a,time]=sample[0]
  chat={id:d.nextId++,project,title,q,a,time,lines:[]}
  d.previewId=chat.id
  d.chats.unshift(chat)
 }
 chat.sub=makeSub()
 d.subView=null
 d.activityOpen=true
 enter(chat.id)
}
function subAction(key,arg){
 const d=current(),c=openChat(),i=Number(arg)
 if(!c?.sub)return
 if(key==='subtoggle'){d.activityOpen=!d.activityOpen;render();$('[data-do=subtoggle]')?.focus({preventScroll:true});return}
 if(key==='subopen'){d.subView=i;render();return}
 if(key==='subback'){d.subView=null;render();return}
 if(key==='substop'){
  const a=c.sub.agents.find(x=>x.id===i)
  if(a?.state!=='running')return
   a.state='stopped'
  render();toast(`已中断「${subAgents[a.agent]}」子代理`);return
 }
 if(key==='shellstop'){
  const s=c.sub.shells.find(x=>x.id===i)
  if(s?.state!=='running')return
  s.state='stopped'
  render();toast('已停止 Shell');return
 }
}
