function effort(index){
 const d=current(),levels=d.models[index].levels
 if(d.thinkingOff.has(index))return '关闭'
 return d.effort.get(index)??(levels.includes('中')?'中':levels.find(level=>level!=='关闭')||'关闭')
}
function selectModel(index){
 const caret=$('.modelPicker').caret
 current().model=index
 render()
 $('.compose textarea').focus({preventScroll:true})
 $('.compose textarea').setSelectionRange(...caret)
}
let pickerReturn=false
function pickerAddProvider(){
 pickerReturn=true
 settings('providers','add')
}
function closeLayer(){
 if($('.fetchList'))return cancelFetch()
 if(pickerReturn){pickerReturn=false;return modelPicker()}
 close(true)
}
function modelPicker(provider){
 const input=$('.compose textarea')
 const caret=[input.selectionStart,input.selectionEnd]
 modal('选择模型',`<div class="search modelSearch">${icon('search')}<input type="search" id="searchModel" aria-label="搜索模型" placeholder="搜索模型" autocomplete="off"></div>
 <div class="modelResults"></div><div class="modelKeys"><span>↑ ↓ 导航</span><span>Enter 选择</span><span>Esc 关闭</span></div>`)
 const dialog=$('.modal')
 dialog.classList.add('modelPicker')
 dialog.onmousedown=e=>{if(e.target.closest('button'))e.preventDefault()}
 dialog.caret=caret
 const d=current(),models=d.models
 const results=$('.modelResults')
 const search=$('#searchModel')
 const update=()=>{
  $('.effortMenu')?.remove()
  const query=search.value.trim().toLowerCase()
  const groups=d.providers.map((p,i)=>{
   const rows=models.flatMap((m,n)=>m.owner===i&&d.prefs.get('providers/'+n)!==false&&
    `${p.name} ${p.connection||''} ${m.name} ${m.id||''}`.toLowerCase().includes(query)?[n]:[])
   if(!rows.length)return ''
   if(!query&&provider===undefined)return `<button class="providerRow" data-do="pickProvider:${i}">${icon('link')}<span class="fill clip">${esc(p.name)}${p.connection&&p.connection!==p.name?' · '+esc(p.connection):''}</span><small>${rows.length} 个模型</small>${icon('next')}</button>`
   if(!query&&provider!==i)return ''
   return `<h3>${esc(p.name)}${p.connection&&p.connection!==p.name?' · '+esc(p.connection):''}</h3>`+rows.map(n=>{
    const model=models[n]
    return `<div class="modelRow" data-index="${n}"><button class="fill modelName" data-do="setModel:${n}">${icon('model')}<span class="fill clip">${esc(model.name)}</span>${d.model===n?icon('check'):''}</button>
     ${model.levels?.length?`<button class="levelButton" data-do="modelLevel" aria-label="${esc(model.name)} 思考强度" aria-haspopup="menu"><span class="levelLabel">${effort(n)}</span>${icon('next')}</button>`:''}</div>`
   }).join('')
  }).join('')
  results.innerHTML=(!query&&provider!==undefined?`<button data-do="model" class="backProject">‹ 返回提供商 <kbd>Alt ↑</kbd></button>`:'')+(groups||'<div class="empty-list">未找到模型</div>')+(!query&&provider===undefined?`<button class="wide dark pickerAdd" data-do="pickerAddProvider">${icon('plus')}添加提供商</button>`:'')
  results.scrollTop=0
  for(const row of results.querySelectorAll('.modelRow'))row.onmouseenter=()=>openEffort(row)
 }
 search.oninput=update
 results.onscroll=()=>$('.effortMenu')?.remove()
 search.onmouseenter=()=>$('.effortMenu')?.remove()
 update()
}
function openEffort(row,keyboard=false){
 $('.effortMenu')?.remove()
 const index=Number(row.dataset.index),d=current(),levels=d.models[index].levels
 if(!levels?.length)return
 const menu=document.createElement('div')
 menu.className='effortMenu'
 menu.setAttribute('role','menu')
 menu.setAttribute('aria-label','思考强度')
 menu.innerHTML='<h3>思考强度</h3>'+levels.map((name,n)=>{
  if(name==='关闭'&&levels.length>1)return `<button data-do="thinking:${index}" role="menuitemcheckbox" aria-checked="${!d.thinkingOff.has(index)}">思考<span class="miniToggle"></span></button>`
  if(d.thinkingOff.has(index))return ''
  return `<button data-do="chooseLevel:${index},${n}" role="menuitemradio" aria-checked="${name===effort(index)}">${name}${name===effort(index)?icon('check'):''}</button>`
 }).join('')
 const dialog=$('.modelPicker')
 dialog.append(menu)
 const scale=$('#mock').getBoundingClientRect().width/1286
 menu.style.top=Math.min((row.getBoundingClientRect().top-dialog.getBoundingClientRect().top)/scale,816-dialog.offsetTop-menu.offsetHeight)+'px'
 menu.dataset.index=index
 if(keyboard)(menu.querySelector('[role=menuitemradio][aria-checked=true]')||menu.querySelector('button')).focus({preventScroll:true})
}
document.addEventListener('keydown',e=>{
 const picker=e.target.closest('.modelPicker')
 if(!picker||e.isComposing)return
 const menu=e.target.closest('.effortMenu')
 const row=e.target.closest('.modelRow')
 const options=menu?[...menu.querySelectorAll('button')]:[...picker.querySelectorAll('.providerRow,.modelName')]
 const active=options.indexOf(e.target)
 if(menu&&['Escape','ArrowLeft'].includes(e.key)){
  picker.querySelector(`[data-index="${menu.dataset.index}"] .modelName`).focus()
  menu.remove()
 }else if(e.altKey&&e.key==='ArrowUp'&&$('.modelResults .backProject'))modelPicker()
 else if(e.key==='ArrowRight'&&row)openEffort(row,true)
 else if(['ArrowUp','ArrowDown'].includes(e.key)&&!e.altKey&&options.length){
  const i=active<0?(e.key==='ArrowUp'?options.length-1:0):(active+(e.key==='ArrowDown'?1:-1)+options.length)%options.length
  if(!menu)$('.effortMenu')?.remove()
  options[i].focus()
 }else if(e.key==='Enter'&&e.target.id==='searchModel')options[0]?.click()
 else return
 e.preventDefault()
 e.stopImmediatePropagation()
},true)
