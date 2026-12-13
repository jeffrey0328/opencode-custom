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
 {name:'Google',models:['Gemini 2.5 Pro','Gemini 2.5 Flash']},
 {name:'OpenRouter',models:['openrouter/auto']},
 {name:'DeepSeek',models:['deepseek-chat','deepseek-reasoner']}
]
function settings(id='general',project,sub){
 const d=current()
 const title=sections.flat().find(row=>row[0]===id)[1]
 const nav=sections.map(group=>group.map(([key,label,k])=>`<button class="setting" data-section="${key}" data-do="section:${key}" aria-pressed="${key===id}">${icon(k)}${label}</button>`).join('')).join('<div class="rule"></div>')
 $('.app').inert=true
 $('#layer').innerHTML=`<div class="shade"><section class="modal settingsDialog" role="dialog" aria-modal="true" aria-label="设置">
 <nav class="settingsNav" aria-label="设置页面"><h2>设置</h2>${nav}</nav>
 <div class="settingsBody"><div class="between"><h2>${title}</h2>${btn('x','close','关闭设置')}</div>
  <small>${id==='devices'?'本机':d.name} · 设计预览</small><div class="settingsScroll">${preferences(id,project,sub)}</div></div></section></div>`
 const focus=$('#archiveQuery')||$('#providerName')||$('.settingsNav [aria-pressed=true]')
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
   if(project===undefined)return `<div class="between providerHead"><h3>已连接的提供商</h3><button class="dark" data-do="addProvider">${icon('plus')}添加提供商</button></div>`+
    d.providers.map((p,i)=>`<button class="field projectLink" data-do="provider:${i}">${icon('link')}<span class="fill clip">${esc(p.name)}</span><small>${models.filter((m,n)=>m.provider===p.name&&d.prefs.get('providers/'+n)!==false).length} 个模型已显示</small>${icon('next')}</button>`).join('')
   const back='<button class="backProject" data-do="section:providers">‹ 全部提供商</button>'
   if(project==='add'){
    const custom=sub==='custom'
    return `${back}<div class="providerDetail"><h3>添加提供商</h3><nav class="tabs providerTabs"><button class="fill" aria-pressed="${!custom}" data-do="addProvider">预设</button><button class="fill" aria-pressed="${custom}" data-do="addProvider:custom">自定义</button></nav>
     <p>本次预览使用示例数据，无需密钥。</p>${custom?`<form id="customProvider">
     <label for="providerName">提供商名称</label><input class="input" id="providerName" placeholder="例如：我的服务" maxlength="40" required>
     <label for="providerURL">接口地址</label><input class="input" id="providerURL" type="url" pattern="https?://.+" placeholder="https://api.example.com/v1" required>
     <label for="providerModels">模型 ID</label><input class="input" id="providerModels" placeholder="多个模型用逗号分隔" maxlength="240" required>
     <div class="err" role="alert"></div><div class="actions"><button type="submit" class="dark">添加</button></div></form>`:
     presets.map((p,i)=>field(p.name,d.providers.some(item=>item.name.toLowerCase()===p.name.toLowerCase())?'<small>已添加</small>':link('preset:'+i,'添加'))).join('')}</div>`
   }
   const provider=d.providers[project]
   return `${back}<div class="providerDetail" data-provider="${project}"><h3>${esc(provider.name)}</h3>${provider.url?value('接口地址',provider.url):''}<p>选择这家提供商在对话输入框中显示的模型。</p>${models.map((m,n)=>m.provider===provider.name?flag(m.name,true,'providers/'+n):'').join('')}</div>`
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
function addProvider(provider){
 const d=current()
 d.providers.push(provider)
 settings('providers',d.providers.length-1)
 toast('已添加 '+provider.name)
}
document.addEventListener('submit',e=>{
 if(e.target.id!=='customProvider')return
 e.preventDefault()
 const name=$('#providerName').value.trim()
 const models=[...new Set($('#providerModels').value.split(/[,，]/).map(v=>v.trim()).filter(Boolean))]
 if(!name||!models.length){$('.err').textContent='请输入名称和至少一个模型 ID。';return}
 if(current().providers.some(p=>p.name.toLowerCase()===name.toLowerCase())){$('.err').textContent='这个提供商名称已存在。';return}
 addProvider({name,url:$('#providerURL').value.trim(),models})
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
