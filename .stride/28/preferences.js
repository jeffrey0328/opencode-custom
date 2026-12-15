Object.assign(paths,{
 keys:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8',
 info:'M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0M12 11v6m0-10v.5',
 phone:'M7 2h10q1 0 1 1v18q0 1-1 1H7q-1 0-1-1V3q0-1 1-1M11 18h2',
 server:'M3 4h18v6H3zM3 14h18v6H3zM6 7h1m-1 10h1'
})
const sections=[
 [['general','偏好设置','filter'],['appearance','外观','palette'],['notifications','通知','bell'],['shortcuts','快捷键','keys'],['archives','已归档对话','archive']],
 [['providers','提供商与模型','model'],['extensions','界面拓展','grid'],['projects','项目','folder']],
 [['devices','设备与连接','screen'],['browser','浏览器','web'],['about','关于','info']]
]
const presets=[
 {name:'Google',login:true,models:['Gemini 2.5 Pro','Gemini 2.5 Flash']},
 {name:'OpenRouter',login:true,models:['openrouter/auto']},
 {name:'DeepSeek',models:['deepseek-chat','deepseek-reasoner']},
 ...initialProviders.map(p=>({...p,login:true}))
]
const protocols=['OpenAI Chat Completions','OpenAI Responses','Anthropic Messages','Google Gemini']
const levelNames=['关闭','低','中','高','超高','最大']
const sampleModels=[
 {id:'studio:lite',name:'Studio Lite',context:'131072',levels:['低','中','高']},
 {id:'studio-pro',name:'Studio Pro',context:'200000',levels:['低','中','高','超高']},
 {id:'studio-max',name:'Studio Max',context:'1000000',levels:['中','高','超高','最大']}
]
function blankModelRow(){
 return {id:'',name:'',context:'128000',levels:['低','中','高']}
}
function modelRowEditor(row,index){
 return `<div class="modelConfigRow"><div class="modelFields">
 <label class="configField">模型 ID<input class="input" data-field="id" value="${esc(row.id)}" placeholder="模型 ID" autocomplete="off"></label>
 <label class="configField">显示名<input class="input" data-field="name" value="${esc(row.name)}" placeholder="可留空" autocomplete="off"></label>
 <label class="configField narrow">最大上下文<input class="input" data-field="context" type="number" min="1" step="1" value="${esc(row.context)}" placeholder="128000"></label>
 <button type="button" class="ico" data-do="dropModelRow:${index}" aria-label="移除第 ${index+1} 个模型" title="移除这个模型">${icon('x')}</button></div>
 <div class="levelPicker"><span>思考强度</span>${levelNames.map(name=>`<label><input type="checkbox" value="${name}"${row.levels.includes(name)?' checked':''}>${name}</label>`).join('')}</div>
 <div class="rowError" hidden></div></div>`
}
function settings(id='general',project,sub){
 const d=current()
 const title=sections.flat().find(row=>row[0]===id)[1]
 const nav=sections.map(group=>group.map(([key,label,k])=>`<button class="setting" data-section="${key}" data-do="section:${key}" aria-pressed="${key===id}">${icon(k)}${label}</button>`).join('')).join('<div class="rule"></div>')
 $('.app').inert=true
 $('#layer').innerHTML=`<div class="shade"><section class="modal settingsDialog" role="dialog" aria-modal="true" aria-label="设置">
 <nav class="settingsNav" aria-label="设置页面"><h2>设置</h2>${nav}</nav>
 <div class="settingsBody"><div class="between"><h2>${title}</h2>${btn('x','close','关闭设置')}</div>
  <small>${id==='devices'?'本机':d.name} · 设计预览</small><div class="settingsScroll">${preferences(id,project,sub)}</div></div></section></div>`
 const focus=$('#archiveQuery')||$('#providerName')||$('#providerConnection')||$('.settingsNav [aria-pressed=true]')
 focus.focus({preventScroll:true})
}
function preferences(id,project,sub){
 const d=id==='devices'?devices[0]:current()
 const heading=t=>`<h3>${t}</h3>`
 const field=(label,content)=>`<div class="field"><span class="fill">${esc(label)}</span>${content}</div>`
 const value=(label,text)=>field(label,`<small>${esc(text)}</small>`)
 const choice=(label,...choices)=>{
  const key=id+'/'+label
  const selected=d.prefs.get(key)??choices[0]
  return field(label,`<div class="choice"><button class="picker" data-do="choices" data-pref="${key}" aria-label="${label}" aria-haspopup="listbox" aria-expanded="false"><span>${selected}</span>${down}</button>
   <div class="choiceMenu" role="listbox" aria-label="${label}" hidden>${choices.map(t=>`<button role="option" aria-selected="${t===selected}" data-do="pick" tabindex="-1">${t}${icon('check')}</button>`).join('')}</div></div>`)
 }
 const flag=(label,initial=true,key=id+'/'+label)=>{
  return field(label,`<button class="switch" role="switch" data-do="pref" data-pref="${esc(key)}" aria-label="${esc(label)}" aria-checked="${d.prefs.get(key)??initial}"><i></i></button>`)
 }
 const link=(action,text)=>`<button class="barbtn" data-do="${action}">${text}</button>`
 const pageList=()=>extras.map(key=>field(pages[key].name,toggle('togglePage:'+key,pages[key].name,!d.hiddenPages.has(key)))).join('')
 switch(id){
  case 'general':return heading('常规')+choice('语言','简体中文','English','繁體中文')+choice('终端','PowerShell','命令提示符')+choice('后续消息行为','即时发送','加入队列')+
   field('首次打开项目时展开右侧工作区',toggle('defaultTools','展开工具区',!!d.defaultTools))+flag('显示智能体')+flag('双指缩放')+flag('拼写检查',false)+flag('关闭窗口后保持后台服务运行')+flag('平滑滚动')+
   heading('时间线')+choice('活动详情','详细','紧凑','仅文本')+choice('时间线宽度','标准','全宽')+flag('折叠长消息')+
   heading('更新')+flag('退出时安装更新',false)
  case 'appearance':return heading('界面')+choice('配色方案','跟随系统','浅色','深色')+choice('主题','默认','灰阶')+choice('界面缩放','100%','110%','125%')+flag('减少动态效果',false)+
   heading('字体')+choice('界面字体','Noto Sans SC','系统默认')+choice('代码字体','OpenMono','系统等宽')+choice('终端字体','OpenMono','系统等宽')
  case 'notifications':return heading('系统通知')+flag('任务完成')+flag('需要批准')+flag('发生错误')+heading('音效')+choice('提示音','默认','轻声','静音')
  case 'shortcuts':return heading('对话')+value('搜索对话','Ctrl K')+value('新对话','Ctrl N')+value('发送消息','Enter')+value('换行','Shift Enter')+heading('页面')+value('关闭弹窗','Esc')
  case 'archives':return `<p>恢复后，对话会回到原来的项目。</p><input class="input" type="search" id="archiveQuery" placeholder="搜索对话标题或项目" aria-label="搜索已归档对话"><div class="archiveList">${archiveRows('')}</div>`
  case 'providers':{
   const models=d.models
   const range=i=>{const start=d.providers.slice(0,i).reduce((n,x)=>n+x.models.length,0);return [start,start+d.providers[i].models.length]}
   const shown=i=>{const [start,end]=range(i);return models.filter((m,n)=>n>=start&&n<end&&d.prefs.get('providers/'+n)!==false).length}
   if(project===undefined)return `<div class="between providerHead"><h3>已连接的提供商</h3><button class="dark" data-do="addProvider">${icon('plus')}添加提供商</button></div>`+
    d.providers.map((p,i)=>`<button class="field projectLink" data-do="provider:${i}">${icon('link')}<span class="fill clip">${esc(p.name)}<small>${p.connection&&p.connection!==p.name?esc(p.connection)+' · ':''}${p.auth?.method==='key'?'密钥':'已登录'}</small></span><small>${shown(i)} 个模型已显示</small>${icon('next')}</button>`).join('')
   const back='<button class="backProject" data-do="section:providers">‹ 全部提供商</button>'
   const tabsNav=`<nav class="tabs providerTabs"><button class="fill" aria-pressed="${sub!=='custom'}" data-do="addProvider">预设</button><button class="fill" aria-pressed="${sub==='custom'}" data-do="addProvider:custom">自定义</button></nav>`
   if(project==='add'){
    const custom=sub==='custom'
    const preset=Number.isInteger(sub)?presets[sub]:null
    if(!custom&&!preset)return `${back}<div class="providerDetail"><h3>添加提供商</h3>${tabsNav}<p>选择一家预设，或自定义接口。同一家可以添加多条连接。</p>${presets.map((p,i)=>field(p.name,link('preset:'+i,'添加'))).join('')}</div>`
    const keyField=`<label>API 密钥<input class="input" id="providerKey" type="password" placeholder="仅供预览，请填示例密钥" autocomplete="off" ${preset?.login?'disabled':'required'}></label>`
    const authBody=preset?.login?`<div class="line authChoice"><label><input type="radio" name="auth" value="login" checked>登录授权</label><label><input type="radio" name="auth" value="key">API 密钥</label></div>
     <div id="loginPanel"><button type="button" class="wide dark" data-do="mockLogin">${icon('expand')}前往登录（示例）</button></div>
     <div id="keyPanel" hidden>${keyField}</div>`:keyField
    return `${back}<div class="providerDetail"><h3>添加提供商</h3>${tabsNav}
     <form id="customProvider">
     ${preset?`${value('提供商',preset.name)}<label>显示名称<input class="input" id="providerConnection" value="默认" maxlength="40" required></label>${authBody}`:`
     <div class="providerFields"><label>名称<input class="input" id="providerName" placeholder="例如：我的服务" maxlength="40" required></label>
     <label>协议类型<select class="input" id="providerProtocol">${protocols.map(name=>`<option>${name}</option>`).join('')}</select></label>
     <label>接口地址<input class="input" id="providerURL" type="url" pattern="https?://.+" placeholder="https://api.example.com/v1" required></label>${authBody}</div>`}
     ${custom?`<div class="between modelConfigHead"><span class="label">模型</span><button type="button" class="barbtn" data-do="fetchModels" disabled title="请先填写接口地址和示例密钥">${icon('update')}获取模型</button></div>
     <div class="modelConfig">${modelRowEditor(blankModelRow(),0)}</div>
     <button type="button" class="wide" data-do="addModelRow">${icon('plus')}添加模型</button>`:''}
     <div class="err" role="alert"></div><div class="actions"><button type="submit" class="dark">添加</button></div></form></div>`
   }
   const provider=d.providers[project]
   const [start,end]=range(project)
   const modelRow=(m,n)=>{
     const meta=[m.id?esc(m.id):'',m.context?'上下文 '+esc(String(m.context)):'',m.id&&m.levels.length?'思考：'+m.levels.join('、'):''].filter(Boolean).join(' · ')
    return `<div class="field"><span class="fill">${esc(m.name)}${meta?`<small>${meta}</small>`:''}</span><button class="switch" role="switch" data-do="pref" data-pref="providers/${n}" aria-label="${esc(m.name)}" aria-checked="${d.prefs.get('providers/'+n)!==false}"><i></i></button></div>`
   }
   return `${back}<div class="providerDetail" data-provider="${project}"><h3>${esc(provider.name)}</h3>
     ${field('显示名称',renaming===project?`<input class="input inlineRename" id="renameValue" aria-label="显示名称" value="${esc(provider.connection||'默认')}" maxlength="40"><button class="barbtn" data-do="saveConnection:${project}">保存</button><button class="barbtn" data-do="cancelConnection:${project}">取消</button>`:`<small>${esc(provider.connection||'默认')}</small><button class="barbtn" data-do="renameConnection:${project}">改名</button>`)}
    ${value('授权',provider.auth?.method==='key'?`密钥 ····${provider.auth.tail}`:'示例登录')}
    ${provider.protocol?value('协议',provider.protocol):''}
    ${provider.url?value('接口地址',provider.url):''}<p>选择这条连接在对话输入框中显示的模型。</p>
    ${models.map((m,n)=>n>=start&&n<end?modelRow(m,n):'').join('')}
    <div class="actions"><button class="danger" data-do="removeProvider:${project}">移除提供商</button></div></div>`
  }
  case 'extensions':return `<p>选择左侧和右侧「拓展」菜单中显示的页面。</p>`+pageList()
  case 'projects':{
   if(project===undefined)return heading('当前设备上的项目')+d.projects.map((name,i)=>`<button class="field projectLink" data-do="detail:${i}">${icon('folder')}<span class="fill clip">${esc(name)}</span>${icon('next')}</button>`).join('')+`<div class="actions">${link('projectList','管理项目')}</div>`
   const name=d.projects[project]
   const tabs=['常规','界面拓展','语言服务器']
   const body=[value('项目名称',name)+value('所属设备',d.name)+value('分支','main'),value('已启用的页面',extras.filter(key=>!d.hiddenPages.has(key)).map(key=>pages[key].name).join('、')||'无'),value('语言服务器','按文件类型自动检测')][sub]
   return `<button class="backProject" data-do="section:projects">‹ 全部项目</button>${heading(esc(name))}<nav class="tabs projectTabs">${tabs.map((label,i)=>`<button class="fill" data-do="detail:${project},${i}" aria-pressed="${sub===i}">${label}</button>`).join('')}</nav><div class="projectDetail">${body}</div>`
  }
  case 'devices':return `<div class="connections">
   <div class="between"><h3>本机可连接的服务器</h3>${link('pair','添加设备')}</div>
   ${devices.slice(1).map((s,i)=>`<div class="field">${machine(s)}<span class="fill">${s.name}<small>${s.online?'在线 · 自建中转':'离线'}</small></span><button data-do="remove:${i+1}">移除</button></div>`).join('')||'<p>还没有添加其他电脑。</p>'}
   <div class="between"><h3>可访问本机的设备</h3>${link('invite','邀请设备')}</div>
   ${d.grants.map((name,i)=>`<div class="field">${icon(name.endsWith('手机')?'phone':'laptop')}<span class="fill">${name}</span><button class="danger" data-do="revoke:${i}">撤销访问</button></div>`).join('')||'<p>暂无已授权设备。</p>'}
   ${heading('连接手机')+flag('允许手机访问')+flag('保持屏幕常亮',false)}</div>`
  case 'browser':return choice('链接打开方式','黑豆内置浏览器','系统默认浏览器')
  case 'about':return `<div class="version">${bean}<b>黑豆</b><small>电脑端 · 界面预览</small></div>`+value('应用名称','BlackBean')
 }
}
let addSub
let renaming=null
function addModelRows(models){
 const list=$('.modelConfig'),start=list.children.length
 list.insertAdjacentHTML('beforeend',models.map((m,i)=>modelRowEditor(m,start+i)).join(''))
 const first=list.children[start]
 first.scrollIntoView({block:'nearest'})
 first.querySelector('[data-field=id]').focus({preventScroll:true})
}
function removeModelRow(button){
 const row=button.closest('.modelConfigRow'),next=row.nextElementSibling||row.previousElementSibling
 row.remove()
 if(!next)return addModelRows([blankModelRow()])
 all('.modelFields button').forEach((b,i)=>b.setAttribute('aria-label',`移除第 ${i+1} 个模型`))
 next.querySelector('[data-field=id]').focus()
}
function fetchModelsDialog(){
 if($('.fetchList'))return cancelFetch()
 const present=new Set(all('.modelFields [data-field=id]').map(input=>input.value.trim()))
 $('.modelConfigHead').insertAdjacentHTML('afterend',`<section class="fetchList" aria-label="获取模型">
  <small>${esc($('#providerProtocol').value)} · 离线示例列表</small>
  ${sampleModels.map((m,i)=>`<label class="field fetchRow"><input type="checkbox" value="${i}"${present.has(m.id)?' disabled':''}><span class="fill">${esc(m.name)}<small>${esc(m.id)} · 上下文 ${m.context} · ${m.levels.join('、')}</small></span>${present.has(m.id)?'<small>已添加</small>':''}</label>`).join('')}
  <div class="actions"><button type="button" data-do="cancelFetch">取消</button><button type="button" class="dark" data-do="applyFetch" disabled>填入选中</button></div></section>`)
 $('.fetchList').scrollIntoView({block:'nearest'})
 const target=$('.fetchRow input:enabled')||$('[data-do=cancelFetch]')
 target.focus({preventScroll:true})
}
function applyFetched(){
 const existing=new Set(all('.modelFields [data-field=id]').map(input=>input.value.trim()))
 const fresh=all('.fetchRow input:checked').map(input=>sampleModels[input.value]).filter(m=>!existing.has(m.id))
 cancelFetch()
 if(!fresh.length)return toast('所选模型已添加')
 for(const row of all('.modelConfigRow')){
  if(!row.dataset.edited&&!row.querySelector('[data-field=id]').value&&!row.querySelector('[data-field=name]').value)row.remove()
 }
 addModelRows(fresh)
}
function cancelFetch(){
 $('.fetchList').remove()
 $('[data-do=fetchModels]').focus({preventScroll:true})
}
document.addEventListener('input',e=>{
 const row=e.target.closest('.modelConfigRow')
 if(row)row.dataset.edited='true'
 if(e.target.closest('.fetchList')){
  $('[data-do=applyFetch]').disabled=!$('.fetchRow input:checked')
  return
 }
 if(!e.target.closest('.providerFields'))return
 $('.fetchList')?.remove()
 const button=$('[data-do=fetchModels]')
 const ready=$('#providerURL').validity.valid&&!!$('#providerKey').value.trim()
 button.disabled=!ready
 button.title=ready?'获取示例模型':'请先填写接口地址和示例密钥'
})
document.addEventListener('change',e=>{
 if(!e.target.matches('.authChoice input'))return
 const login=e.target.value==='login'
 $('#loginPanel').hidden=!login
 $('#keyPanel').hidden=login
 $('#providerKey').disabled=login
 $('#providerKey').required=!login
 $('#customProvider .err').textContent=''
})
function addProvider(provider){
 const d=current()
 d.providers.push(provider)
 toast('已添加 '+provider.name+(provider.connection&&provider.connection!==provider.name?' · '+provider.connection:''))
 if(pickerReturn){pickerReturn=false;return modelPicker()}
 settings('providers',d.providers.length-1)
}
function dropProvider(index){
 const d=current(),p=d.providers[index]
 if(d.providers.length===1)return toast('请至少保留一家提供商')
 const start=d.providers.slice(0,index).reduce((n,x)=>n+x.models.length,0)
 const len=p.models.length
 const shift=n=>n<start?n:n>=start+len?n-len:null
 d.model=shift(d.model)??0
 d.prefs=new Map([...d.prefs].flatMap(([k,v])=>{
  if(!k.startsWith('providers/'))return [[k,v]]
  const n=shift(Number(k.slice(10)))
  return n==null?[]:[['providers/'+n,v]]
 }))
 d.effort=new Map([...d.effort].flatMap(([k,v])=>{const n=shift(k);return n==null?[]:[[n,v]]}))
 d.thinkingOff=new Set([...d.thinkingOff].map(shift).filter(n=>n!=null))
 d.providers.splice(index,1)
 render()
 settings('providers')
 toast('已移除 '+p.name+' · '+(p.connection||'默认'))
}
document.addEventListener('submit',e=>{
 if(e.target.id!=='customProvider')return
 e.preventDefault()
 const preset=Number.isInteger(addSub)?presets[addSub]:null
 const key=$('#providerKey').value.trim()
 if(preset){
  const connection=$('#providerConnection').value.trim()
  if(!connection){$('.err').textContent='请输入连接名称。';return}
  if(current().providers.some(p=>p.name.toLowerCase()===preset.name.toLowerCase()&&(p.connection||'默认').toLowerCase()===connection.toLowerCase())){$('.err').textContent='这家提供商下已有同名连接。';return}
  const login=!!$('.authChoice [value=login]:checked')
  if(login&&!$('#loginPanel').dataset.done){$('.err').textContent='请先完成示例登录。';return}
  if(!login&&!key){$('.err').textContent='请填写示例密钥。';return}
  return addProvider({name:preset.name,connection,url:'',models:preset.models,levels:preset.levels,auth:login?{method:'login'}:{method:'key',tail:key.slice(-4)}})
 }
 const name=$('#providerName').value.trim()
 const url=$('#providerURL').value.trim()
 const protocol=$('#providerProtocol').value
 if(!name){$('.err').textContent='请输入名称。';return}
 if($('.fetchList'))return applyFetched()
 const rows=[...document.querySelectorAll('.modelConfigRow')].map(row=>({
  id:row.querySelector('[data-field=id]').value.trim(),
  name:row.querySelector('[data-field=name]').value.trim(),
  context:row.querySelector('[data-field=context]').value.trim(),
  levels:[...row.querySelectorAll('.levelPicker input:checked')].map(input=>input.value)
 }))
 const mark=(n,text)=>{
  const row=document.querySelectorAll('.modelConfigRow')[n]
  row.classList.add('invalid')
  const box=row.querySelector('.rowError')
  box.textContent=text
  box.hidden=false
 }
 for(const row of document.querySelectorAll('.modelConfigRow')){
  row.classList.remove('invalid')
  const box=row.querySelector('.rowError')
  box.textContent=''
  box.hidden=true
 }
 if(!rows.length||rows.some(row=>!row.id)){
  rows.forEach((row,n)=>{if(!row.id)mark(n,'请填写模型 ID')})
  $('.err').textContent='请至少填写一个模型 ID。'
  return
 }
 const seen=new Set()
 let duplicate=false
 rows.forEach((row,n)=>{
  if(seen.has(row.id)){duplicate=true;mark(n,'模型 ID 重复')}
  else seen.add(row.id)
 })
 if(duplicate){$('.err').textContent='同一个模型 ID 只能添加一次。';return}
 if(!key){$('.err').textContent='请粘贴 API 密钥。';return}
 if(current().providers.some(p=>p.name.toLowerCase()===name.toLowerCase())){$('.err').textContent='这家提供商下已有同名连接。';return}
 addProvider({name,connection:name,url,protocol,models:rows.map(row=>({id:row.id,name:row.name||row.id,context:Number(row.context)||128000,levels:row.levels})),auth:{method:'key',tail:key.slice(-4)}})
})
function closeChoices(focus=false){
 const menu=$('.choiceMenu:not([hidden])')
 if(!menu)return
 menu.hidden=true
 menu.previousElementSibling.setAttribute('aria-expanded',false)
 if(focus)menu.previousElementSibling.focus({preventScroll:true})
}
document.addEventListener('pointerdown',e=>{
 if(!e.target.closest('.choice'))closeChoices()
})
document.addEventListener('keydown',e=>{
 const choice=e.target.closest('.choice')
 if(!choice)return
 if(e.key==='Tab')return closeChoices(true)
 if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return
 e.preventDefault()
 if(choice.querySelector('.choiceMenu').hidden)return choice.querySelector('.picker').click()
 const options=[...choice.querySelectorAll('[role=option]')]
 const next=options.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)
 options[e.key==='Home'?0:e.key==='End'?options.length-1:(next+options.length)%options.length].focus()
})
