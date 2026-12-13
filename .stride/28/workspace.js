Object.assign(paths,{
 inspect:'M9 3H4q-1 0-1 1v5M15 3h5q1 0 1 1v5M3 15v5q0 1 1 1h5M10 10l11 4-5 2-2 5zM16 16l5 5',
 addPage:'M13 21H5V3h9l5 5v4M13 3v6h6M15 18h7m-3.5-3.5v7',
 quote:'M10 5H7a4 4 0 0 0-4 4v3h7v7H3v-7M21 5h-3a4 4 0 0 0-4 4v3h7v7h-7v-7',
 grid:'M3 3h7v7H3zM14 14h7v7h-7zM3 14h7v7H3zM17.5 3v7M14 6.5h7',
 web:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20',
 update:'M20 9a8.5 8.5 0 1 0 0 6M20 4v5h-5M12 7v9m-4-4 4 4 4-4',
 expand:'M14 3h7v7m0-7-9 9M9 5H5q-2 0-2 2v12q0 2 2 2h12q2 0 2-2v-4',
 palette:'M12 2a10 10 0 0 0 0 20q3 0 2-3t2-4h2c7 0 4-13-6-13M7 9h.5M12 6.5h.5M17 9h.5M6.5 14h.5'
})

// An extra interface page contributes one menu item and its own tab content.
const pages={
 files:{name:'文件',icon:'folder',body:documents},
 web:{name:'网页',icon:'web',body:website},
 terminal:{name:'终端',icon:'terminal',body:consolePage},
 review:{name:'审查',icon:'branch',body:changes},
 palette:{name:'项目色板',icon:'palette',extra:true,body:palette},
 notes:{name:'随手记',icon:'edit',extra:true,body:()=>`<div class="paper"><h1>随手记</h1><p>${esc(current().project)} · ${current().name}</p><textarea id="memo" aria-label="随手记" placeholder="记下想法…">${esc(space().memo)}</textarea></div>`}
}
const builtins=Object.keys(pages).filter(id=>!pages[id].extra)
const extras=Object.keys(pages).filter(id=>pages[id].extra)
const files=['项目说明.md','界面草稿.svg','版本记录.md']
const sizes={
 left:{label:'左侧栏',min:240,max:388,initial:278,sign:1,element:'aside'},
 right:{label:'右侧工作区',min:304,max:556,initial:404,sign:-1,element:'.side'}
}
function maximum(id){
 const widths=current().widths
 // Reserve 420 px for the chat and 28 px for the gutter and outer margin.
 return Math.min(sizes[id].max,1286-420-28-widths[id==='left'?'right':'left'])
}
function splitter(id){
 const conf=sizes[id]
 return `<div class="splitter" data-edge="${id}" role="separator" aria-label="调整${conf.label}宽度" aria-orientation="vertical" aria-valuemin="${conf.min}" aria-valuemax="${maximum(id)}" aria-valuenow="${current().widths[id]}" tabindex="0" title="拖动调整${conf.label}宽度，双击恢复默认"></div>`
}
function resizeSide(handle,width){
 const id=handle.dataset.edge,conf=sizes[id]
 const value=Math.min(maximum(id),Math.max(conf.min,Math.round(width)))
 current().widths[id]=value
 $(conf.element).style.width=value+'px'
 handle.setAttribute('aria-valuenow',value)
 for(const separator of all('.splitter'))separator.setAttribute('aria-valuemax',maximum(separator.dataset.edge))
}
document.addEventListener('pointerdown',e=>{
 const handle=e.target.closest('.splitter')
 if(!handle||e.button!==0)return
 const id=handle.dataset.edge
 const start=e.clientX,width=current().widths[id]
 const scale=$('#mock').getBoundingClientRect().width/1286
 handle.setPointerCapture(e.pointerId)
 handle.classList.add('moving')
 handle.onpointermove=move=>resizeSide(handle,width+sizes[id].sign*(move.clientX-start)/scale)
 handle.onlostpointercapture=()=>{
  handle.onpointermove=null
  handle.classList.remove('moving')
 }
})
document.addEventListener('dblclick',e=>{
 if(e.target.matches('.splitter'))resizeSide(e.target,sizes[e.target.dataset.edge].initial)
})
document.addEventListener('keydown',e=>{
 if(!e.target.matches('.splitter'))return
 const id=e.target.dataset.edge,conf=sizes[id],value=current().widths[id]
 const keys={ArrowLeft:value-conf.sign*24,ArrowRight:value+conf.sign*24,Home:conf.min,End:maximum(id),Enter:conf.initial}
 if(!Object.hasOwn(keys,e.key))return
 e.preventDefault()
 resizeSide(e.target,keys[e.key])
})
function space(d=current()){
 if(!d.spaces.has(d.project))d.spaces.set(d.project,{
  file:0,logs:[],command:'',site:false,color:0,memo:'',tabs:[],folded:false,
  widths:{left:sizes.left.initial,right:sizes.right.initial},panel:d.defaultTools?'files':'',lastTool:'files'
 })
 return d.spaces.get(d.project)
}
function pageTabs(){
 const d=current()
 const tabs=space().tabs
 if(!tabs.length)return ''
 const tab=(id,name,k)=>`<div class="sheet ${d.active===id?'active':''}"><button data-do="tab:${id}" aria-pressed="${d.active===id}">${icon(k)}${name}</button>${id==='chat'?'':btn('x','drop:'+id,'关闭'+name)}</div>`
 return `<nav class="pageTabs" aria-label="已打开的页面">${tab('chat',titles[d.page],'chat')}${tabs.map(id=>tab(id,pages[id].name,pages[id].icon)).join('')}</nav>`
}
function extensions(b,right=false){
 const d=current()
 const item=id=>opt((right?'panel:':'open:')+id,pages[id].name,pages[id].icon,(right?d.panel:d.active)===id)
 const available=extras.filter(id=>!d.hiddenPages.has(id))
 popup(b,`<div class="label">${right?'在右侧打开拓展':'在独立页面打开拓展'}</div>${available.map(item).join('')||'<div class="label">可在「设置 → 界面拓展」启用</div>'}`,246)
}
function toggle(action,label,enabled){
 return `<button role="switch" aria-label="${esc(label)}" aria-checked="${enabled}" class="switch" data-do="${action}"><i></i></button>`
}
function documents(compact){
 const f=space().file
 const project=esc(current().project)
 const list=`<div class="tree"><h3>${project}</h3>${files.map((name,i)=>`<button class="files ${i===f?'active':''}" data-do="file:${i}">${icon('file')}${name}</button>`).join('')}</div>`
 const content=[
  `<h1>${project}</h1><p>设备切换与工作区预览</p><hr><h2>工作区</h2><p>项目、对话和草稿按设备分别保存。切换设备后，可以从上次停下的地方继续。</p><h2>页面</h2><p>文件、网页和终端既可以和对话并排看，也可以单独打开。顶部的标签能带你回到已经打开的页面。</p>`,
  `<div class="art">${bean}<b>黑豆</b></div>`,
  '<h1>版本记录</h1><p>新增独立页面和设备切换。</p><p>更新项目入口，补充通知与检查更新。</p>'
 ]
 return `<div class="reader">${list}<article class="document"><small>${files[f]}</small>${content[f]}</article></div>`
}
function website(){
 const history=space().site
 return `<div class="browserPage">
 <div class="address">${icon('web')}<span class="clip">blackbean.example/${history?'updates':''}</span></div>
 <div class="webActions"><button data-do="inspect" aria-pressed="false">${icon('inspect')}选元素</button><button data-do="addPage">${icon('addPage')}页面加入对话</button></div>
 <div class="website">
 <span data-element="图片" aria-label="黑豆标志">${bean}</span><h1 data-element="标题">${history?'更新记录':'黑豆'}</h1>
 <p data-element="正文">${history?'文件和网页可以在独立标签中查看。':'在不同设备上，接着上次的工作。'}</p>
 <button class="dark" data-element="按钮" data-do="browse">${history?'返回首页':'查看更新记录'}${icon('arrow')}</button>
 <div class="selectTip">点选网页内容 · Esc 退出</div></div>
 <div class="annotation" hidden><div class="between"><strong class="clip"></strong>${btn('x','cancelPick','取消选择')}</div>
 <input aria-label="元素批注" placeholder="添加批注（可选）…">
 <div class="between"><button data-do="reselect">重新选择</button><button class="dark" data-do="addElement">加入对话</button></div></div></div>`
}
function selectMode(on){
 const root=$('.browserPage')
 root.classList.toggle('selecting',on)
 root.querySelector('[data-do=inspect]').setAttribute('aria-pressed',on)
 root.querySelector('.selectedElement')?.classList.remove('selectedElement')
 root.querySelector('.annotation').hidden=true
 root.querySelector('.annotation input').value=''
 if(!on)root.querySelector('[data-do=inspect]').focus({preventScroll:true})
}
document.addEventListener('click',e=>{
 const element=e.target.closest('.selecting [data-element]')
 if(!element)return
 e.preventDefault()
 e.stopImmediatePropagation()
 $('.selectedElement')?.classList.remove('selectedElement')
 element.classList.add('selectedElement')
 $('.annotation strong').textContent=element.dataset.element+' · '+(element.getAttribute('aria-label')||element.textContent)
 $('.annotation').hidden=false
 $('.annotation input').focus()
},true)
document.addEventListener('keydown',e=>{
 if(e.isComposing||!e.target.matches('.annotation input')||e.key!=='Enter')return
 e.preventDefault()
 $('[data-do=addElement]').click()
})
function attachWeb(element){
 const url='https://'+$('.address span').textContent
 const title=$('.website h1').textContent
 const comment=$('.annotation input').value.trim()
 const text=element?$('.annotation strong').textContent+(comment?' · '+comment:''):'页面 · '+title
 addReferences([{text,url,icon:element?'inspect':'web'}])
}
function addReferences(attachments){
 const d=current()
 const items=d.references.get(draftKey())||[]
 for(const entry of attachments){
  if(!items.some(item=>item.text===entry.text&&item.url===entry.url))items.push(entry)
 }
 d.references.set(draftKey(),items)
 d.active='chat'
 render()
 $('.quoted').scrollTop=$('.quoted').scrollHeight
 $('.compose textarea').focus({preventScroll:true})
}
function consolePage(){
 const s=space()
 return `<div class="console"><div class="between">${current().name} · ${esc(current().project)}${btn('x','clear','清屏')}</div>
 <div class="output"><small>模拟终端 · 可试用 help、ls、pwd、clear</small>${s.logs.map(l=>`<pre>${esc(l)}</pre>`).join('')}</div>
 <label>› <input id="command" aria-label="演示命令" autocomplete="off" value="${esc(s.command)}" ${current().online?'':'disabled placeholder="设备离线"'}></label></div>`
}
function runSample(){
 if(!current().online)return
 const s=space(),cmd=s.command.trim()
 const replies=new Map([['ls',files.join('\n')],['pwd','项目 / '+current().project],['help','ls  列出示例文件\npwd  查看项目位置\nclear  清屏']])
 if(cmd==='clear')s.logs=[]
 else if(cmd)s.logs.push('› '+cmd+'\n'+(replies.get(cmd)||'此处仅预览示例命令。'))
 s.command=''
 render()
 $('#command').focus({preventScroll:true})
}
function changes(){
 return `<div class="paper"><h1>审查</h1><p>项目说明.md · 2 处新增</p><pre class="review">+ 新增设备切换入口\n+ 草稿按设备保留</pre></div>`
}
function palette(){
 const colors=[['银灰','#D9DBE0'],['墨黑','#25262A'],['松绿','#38795C'],['暖杏','#F4CC9D'],['雾蓝','#A8BFD4']]
 const index=space().color
 return `<div class="paper"><h1>项目色板</h1><p>${esc(current().project)} · 界面拓展示例</p>
 <div class="swatches">${colors.map(([name,hex],i)=>`<button data-do="swatch:${i}" aria-pressed="${index===i}"><i style="background:${hex}"></i>${name}<small>${hex}</small></button>`).join('')}</div>
 <div class="sampleArt" style="background:${colors[index][1]};color:${[1,2].includes(index)?'white':'#222'}">${bean}<b>${colors[index][0]}</b></div></div>`
}
const categories=[
 ['插件','为助手添加功能',['对话导出','格式整理']],
 ['技能','让助手按指定方法完成工作',['设计评审','整理周报']],
 ['MCP','连接外部工具与服务',['任务台','浏览器']]
]
function customize(index=0){
 const [name,desc,items]=categories[index]
 modal('自定义',`<p>${current().name} · 示例配置</p>
 <nav class="tabs">${categories.map(([label],i)=>`<button class="fill" data-do="customTab:${i}" aria-pressed="${i===index}">${label}</button>`).join('')}</nav>
 <div class="customContent"><p>${name} · ${desc}</p>${items.map((item,i)=>`<div class="field"><span class="fill">${item}</span>${toggle('enable:'+index+','+i,item,!current().disabled.has(item))}</div>`).join('')}</div>`)
}
function automation(){
 const d=current()
 modal('自动化',`<p>${d.name} · 计划任务演示</p>${d.jobs.map((job,i)=>`<div class="field">${icon('clock')}<span class="fill">${esc(job.name)}<small>${esc(job.when)}</small></span>${toggle('job:'+i,job.name,job.enabled)}</div>`).join('')}
 <button class="wide dark" data-do="schedule">${icon('plus')}新建自动化</button>`)
}
function archiveRows(query){
 const d=current()
 const rows=d.chats.filter(c=>d.archived.has(c.id)&&[c.title,c.project].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
 return rows.map(c=>`<div class="field"><span class="fill">${esc(c.title)}<small>${esc(c.project)}</small></span><button data-do="restore:${c.id}">恢复</button><button class="danger" data-do="removeChat:${c.id}">删除</button></div>`).join('')||`<div class="empty-list">${d.archived.size?'没有匹配的对话':'暂无已归档对话'}</div>`
}
function quotePreview(){
 const items=current().references.get(draftKey())||[]
 return `<div class="quoted">${items.map((q,n)=>`<div class="line">${icon(q.icon)}<span class="fill clip" title="${esc(q.text)}">${esc(q.text)}${q.url?`<small class="clip">${esc(q.url)}</small>`:''}</span>${btn('x','unquote:'+n,'移除引用')}</div>`).join('')}</div>`
}
function showQuote(){
 $('#quoteAction')?.remove()
 const selection=getSelection()
 const chat=$('.chat')
 if(!chat||!selection.rangeCount||selection.isCollapsed||!selection.toString().trim()||$('#layer').childElementCount)return
 const range=selection.getRangeAt(0)
 if(!chat.contains(range.commonAncestorContainer))return
 const rect=range.getClientRects()[0]
 const feed=$('.feed').getBoundingClientRect()
 if(!rect||rect.bottom<feed.top||rect.top>feed.bottom)return
 const base=$('#mock').getBoundingClientRect(),scale=base.width/1286
 const action=document.createElement('button')
 action.id='quoteAction'
 action.dataset.do='quote'
 action.innerHTML=icon('quote')+'引用'
 action.style.left=Math.max(8,Math.min(1196,(rect.right-base.left)/scale-40))+'px'
 action.style.top=((rect.top-base.top)/scale-42)+'px'
 action.onmousedown=e=>e.preventDefault()
 $('#mock').append(action)
}
document.addEventListener('selectionchange',showQuote)
document.addEventListener('scroll',e=>{if(e.target.matches?.('.feed'))showQuote()},true)
function contextActions(anchor,type,i,point){
 const d=current(),project=type==='project',item=project?d.projects[i]:i
 const set=project?d.favorites:d.pins
 const pinned=[...set].filter(key=>project?!d.hiddenProjects.has(key):!d.archived.has(key)&&d.chats.some(c=>c.id===key&&!d.hiddenProjects.has(c.project)))
 const index=pinned.indexOf(item)
 const actions=[opt((project?'pinProject:':'pin:')+i,(set.has(item)?'取消置顶':'置顶')+(project?'项目':'对话'),'pin')]
 const move=key=>`movePin:${type},${i},${project?d.projects.indexOf(key):key}`
 if(index>0)actions.push(opt(move(pinned[index-1]),'上移','up'))
 if(index>=0&&index<pinned.length-1)actions.push(opt(move(pinned[index+1]),'下移','down'))
 actions.push('<div class="rule"></div>',project?opt('closeProject:'+i,'关闭项目','x'):opt('archive:'+i,'归档对话','archive')+opt('removeChat:'+i,'删除对话','x'))
 popup(anchor,actions.join(''),202,point)
}
document.addEventListener('contextmenu',e=>{
 const target=e.target.closest('.entry,.project,.recent button')
 if(!target)return
 e.preventDefault()
 const button=target.matches('button')?target:target.querySelector('button')
 const [type,id]=button.dataset.do.split(':')
 contextActions(button,type==='fold'?'project':'chat',Number(id),e.clientX||e.clientY?e:undefined)
})
function workspaceAction(key,arg,b){
 const d=current(),i=Number(arg)
 if(key==='inspect')return selectMode(b.getAttribute('aria-pressed')!=='true')
 if(key==='reselect')return selectMode(true)
 if(key==='cancelPick')return selectMode(false)
 if(key==='addElement'||key==='addPage')return attachWeb(key==='addElement')
 if(key==='quote'||key==='unquote'){
  const items=d.references.get(draftKey())||[]
  if(key==='quote'){
   const text=getSelection().toString().trim()
   if(text)items.push({text,icon:'quote'})
   getSelection().removeAllRanges()
   b.remove()
  }else items.splice(i,1)
  d.references.set(draftKey(),items)
  $('.quoted').outerHTML=quotePreview()
  $('.quoted').scrollTop=$('.quoted').scrollHeight
  $('.compose textarea').focus({preventScroll:true})
  return
 }
 if(key==='projectList'){
  return modal('管理项目',`<p>勾选要在侧栏显示的项目，点图钉置顶。隐藏项目会保留对话和草稿。</p>${d.projects.map((name,n)=>`<div class="field"><label class="line fill"><input type="checkbox" ${d.hiddenProjects.has(name)?'':'checked'}>${esc(name)}</label><button aria-pressed="${d.favorites.has(name)}" data-do="favorite:${n}" title="置顶项目" aria-label="置顶${esc(name)}">${icon('pin')}</button></div>`).join('')}<div class="actions"><button data-do="close">取消</button><button class="dark" data-do="applyProjects">完成</button></div>`)
 }
 if(key==='favorite'){b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true');return}
 if(key==='applyProjects'){
  d.hiddenProjects=new Set(d.projects.filter((name,n)=>!all('.modal input')[n].checked))
  d.favorites=new Set([...d.favorites,...d.projects].filter(name=>$(`[data-do="favorite:${d.projects.indexOf(name)}"]`).getAttribute('aria-pressed')==='true'))
  return render()
 }
 if(key==='extensions')return extensions(b)
 if(key==='togglePage'){
  if(d.hiddenPages.has(arg))d.hiddenPages.delete(arg)
  else d.hiddenPages.add(arg)
  b.setAttribute('aria-checked',!d.hiddenPages.has(arg))
  return
 }
 if(key==='open'||key==='tab'){
  if(key==='open'&&!space().tabs.includes(arg))space().tabs.push(arg)
  d.active=arg
  render()
  if(arg==='terminal')$('#command').focus({preventScroll:true})
  return
 }
 if(key==='drop'){
  space().tabs=space().tabs.filter(id=>id!==arg)
  if(d.active===arg)d.active='chat'
  return render()
 }
 if(key==='file'){space().file=i;return render()}
 if(key==='swatch'){space().color=i;return render()}
 if(key==='browse'){space().site=!space().site;return render()}
 if(key==='clear'){space().logs=[];return render()}
 if(key==='customize')return customize()
 if(key==='customTab')return customize(i)
 if(key==='enable'){
  const [group,index]=arg.split(',').map(Number)
  const item=categories[group][2][index]
  if(d.disabled.has(item))d.disabled.delete(item)
  else d.disabled.add(item)
  return customize(group)
 }
 if(key==='automation')return automation()
 if(key==='job'){d.jobs[i].enabled=!d.jobs[i].enabled;return automation()}
 if(key==='schedule')return modal('新建自动化',`<p>仅在本次演示中保存，不会定时运行。</p><label for="jobName">任务名称</label><input class="input" id="jobName" value="整理项目进展" maxlength="30"><label for="when">运行时间</label><select class="input" id="when"><option>每天 09:00</option><option>每周一 10:00</option></select><div class="actions"><button data-do="automation">取消</button><button class="dark" data-do="addJob">保存</button></div>`)
 if(key==='addJob'){
  const name=$('#jobName').value.trim()
  if(!name)return $('#jobName').focus()
  d.jobs.push({name,when:$('#when').value,enabled:true})
  return automation()
 }
 if(key==='settings')return settings()
 if(key==='section')return settings(arg)
 if(key==='provider')return settings('providers',i)
 if(key==='addProvider')return settings('providers','add',arg)
 if(key==='preset')return addProvider(presets[i])
 if(key==='choices'){
  const menu=b.nextElementSibling
  if(!menu.hidden)return closeChoices(true)
  closeChoices()
  b.setAttribute('aria-expanded',true)
  menu.hidden=false
  menu.classList.remove('above')
  if(menu.getBoundingClientRect().bottom>$('.settingsScroll').getBoundingClientRect().bottom)menu.classList.add('above')
  menu.querySelector('[aria-selected=true]').focus({preventScroll:true})
  return
 }
 if(key==='pick'){
  const picker=b.closest('.choice').querySelector('.picker')
  d.prefs.set(picker.dataset.pref,b.textContent)
  picker.firstElementChild.textContent=b.textContent
  b.parentElement.querySelector('[aria-selected=true]').setAttribute('aria-selected',false)
  b.setAttribute('aria-selected',true)
  return closeChoices(true)
 }
 if(key==='detail'){
  const [project,sub]=arg.split(',').map(Number)
  return settings('projects',project,sub||0)
 }
 if(key==='pref'){
  const value=b.getAttribute('aria-checked')!=='true'
  if(!value&&b.dataset.pref.startsWith('providers/')){
   const other=d.models.findIndex((m,n)=>b.dataset.pref!=='providers/'+n&&d.prefs.get('providers/'+n)!==false)
   if(other<0)return toast('请至少保留一个可用模型')
   if(b.dataset.pref==='providers/'+d.model){
    const index=Number(b.closest('.providerDetail').dataset.provider)
    d.model=other
    d.prefs.set(b.dataset.pref,false)
    render()
    return settings('providers',index)
   }
  }
  const target=b.dataset.pref.startsWith('devices/')?devices[0]:d
  target.prefs.set(b.dataset.pref,value)
  b.setAttribute('aria-checked',value)
  return
 }
 if(key==='restore'){
  const chat=d.chats.find(c=>c.id===i)
  d.archived.delete(i)
  d.collapsed.delete(chat.project)
  d.hiddenProjects.delete(chat.project)
  d.query=''
  render()
  settings('archives')
  toast('已恢复到「'+chat.project+'」')
  return
 }
 if(key==='updates')return modal('检查更新',`<div class="version">${bean}<h2>已是最新版本</h2><small>本机 · 示例检查结果</small></div><button class="wide dark" data-do="close">完成</button>`)
 if(key==='defaultTools'){d.defaultTools=!d.defaultTools;b.setAttribute('aria-checked',d.defaultTools);return}
 if(key==='actions')return contextActions(b,'chat',i)
 if(key==='pin'||key==='pinProject'){
  const set=key==='pin'?d.pins:d.favorites
  const item=key==='pin'?i:d.projects[i]
  if(set.has(item))set.delete(item)
  else set.add(item)
  return render()
 }
 if(key==='movePin'){
  const [kind,from,to]=arg.split(',')
  const project=kind==='project'
  const order=project?'favorites':'pins'
  const list=[...d[order]]
  const index=n=>list.indexOf(project?d.projects[Number(n)]:Number(n))
  const a=index(from),b=index(to)
  d[order]=new Set(list.map((item,n)=>n===a?list[b]:n===b?list[a]:item))
  return render()
 }
 if(key==='closeProject'){
  const name=d.projects[i]
  d.hiddenProjects.add(name)
  if(d.project===name){
   d.project=d.projects.find(p=>!d.hiddenProjects.has(p))||name
   d.active='chat';d.page='home';d.current=null
  }
  render()
  return toast('已关闭「'+name+'」，可从项目选择器重新打开')
 }
 if(key==='archive'){
  d.archived.add(i)
  if(d.current===i){d.page='draft';d.current=null}
  render()
  toast('已归档，可在「设置 → 已归档对话」中恢复')
  return
 }
 if(key==='removeChat')return modal('删除对话？',`<p>${esc(d.chats.find(c=>c.id===i).title)}</p><div class="actions"><button data-do="${d.archived.has(i)?'section:archives':'close'}">取消</button><button class="danger dark" data-do="deleteChat:${i}">删除</button></div>`)
 if(key==='deleteChat'){
  const archived=d.archived.delete(i)
  d.pins.delete(i)
  d.chats=d.chats.filter(c=>c.id!==i)
  if(i===0)d.pending=0
  delete d.drafts['chat:'+i]
  d.references.delete('chat:'+i)
  if(d.current===i){d.page='draft';d.current=null}
  render()
  if(archived)settings('archives')
  return
 }
}
