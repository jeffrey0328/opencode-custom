Object.assign(paths,{
 question:'M21 11.5A9 9 0 0 1 8 19.6L3 21l1.4-5A9 9 0 1 1 21 11.5ZM9.5 9a2.5 2.5 0 1 1 4 2L12 12.3V13m0 3h.01',
 shield:'M12 2 3.5 5.5V11c0 5 3.7 8.8 8.5 11 4.8-2.2 8.5-6 8.5-11V5.5zM12 7.5V12m0 4h.01'
})
const questions=[
 {title:'先看哪一端的启动效果？',options:[
  ['手机和电脑一起看','对比两端的动效节奏'],
  ['只看手机端','竖屏预览'],
  ['只看电脑端','横屏预览']
 ]},
 {title:'预览里要标出哪些细节？',options:[
  ['标志合拢','两半黑豆开始移动和合拢的时刻'],
  ['名称出现','文字的位置与淡入时间'],
  ['进入首页','启动画面切换到首页的时刻']
 ]}
]
const decisions=['允许一次','始终允许','拒绝']
function previewCard(kind){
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
 if(chat.card)chat[chat.card.kind]=chat.card
 chat.card=chat[kind]||{kind,step:0,answers:[[],[]],custom:['','']}
 chat.card.folded=false
 enter(chat.id)
}
function requestCard(card){
 const d=current(),permission=card.kind==='permission'
 const step=card.step,question=questions[step]
 const title=permission?'需要权限':`问题 ${step+1} / ${questions.length}`
 const heading=permission?(selected?'允许在浏览器中打开首页预览吗？':'允许保存启动画面的预览视频吗？'):question.title
 const action=card.folded?'展开':'收起'
 const head=`<div class="between requestHead">
  <div class="line">${icon(permission?'shield':'question')}<b>${title}</b><span>${permission?esc(d.name):step?'多选':'单选'}</span></div>
  <button class="ico" data-do="card:fold" aria-expanded="${!card.folded}" aria-label="${action}${permission?'权限请求':'问题'}">${down}</button></div>
  <h3>${heading}</h3>`
 const option=(name,hint,n,checked)=>`<label class="requestOption">
  <input type="${!permission&&step?'checkbox':'radio'}" name="requestOption" value="${n}" ${checked?'checked':''}>
  <span>${name}</span>${hint?`<small>${hint}</small>`:''}</label>`
 const body=permission?`<div class="resource">${icon(selected?'web':'file')}<code>${selected?'https://blackbean.example/':'黑豆 / 预览 / 启动画面.mp4'}</code></div>
  ${decisions.map((name,n)=>option(name,[
   selected?'仅打开这一次':'仅保存这个视频',
   selected?'以后打开该网址不再询问':'以后写入「黑豆 / 预览」不再询问',
   selected?'不打开网页':'不写入文件'
  ][n],n,card.choice===n)).join('')}`:
  question.options.map(([name,hint],n)=>option(name,hint,n,card.answers[step].includes(n))).join('')+
  `<label class="ownAnswer">${icon('edit')}<input aria-label="自己的答案" placeholder="${step?'补充其他细节…':'或者，输入自己的答案…'}" maxlength="160" value="${esc(card.custom[step])}"></label>`
 return `<section aria-label="${title}" class="requestCard ${card.kind} ${card.folded?'collapsed':''}">${head}
  ${card.folded?'':`<div class="requestOptions">${body}</div>
   <div class="requestFoot line">
    ${permission?'<small>选择后，再点确认</small>':'<button data-do="card:skip">跳过</button>'}
    <div class="fill"></div>${!permission&&step?'<button data-do="card:back">上一题</button>':''}
    <button class="dark" data-do="card:submit" ${canSubmit(card)?'':'disabled'}>${permission?'确认':step?'提交回答':'下一题'}</button>
   </div>`}</section>`
}
function canSubmit(card){
 if(!current().online)return false
 if(card.kind==='permission')return card.choice!==undefined
 return card.answers[card.step].length>0||!!card.custom[card.step].trim()
}
document.addEventListener('input',e=>{
 if(!e.target.closest('.requestCard'))return
 const card=openChat().card
 const step=card.step
 if(card.kind==='permission')card.choice=Number(e.target.value)
 else if(e.target.name==='requestOption'){
  card.answers[step]=all('.requestOption input:checked').map(input=>Number(input.value))
  if(!step)card.custom[step]=$('.ownAnswer input').value=''
 }else{
  card.custom[step]=e.target.value
  if(!step&&e.target.value.trim()){
   card.answers[step]=[]
   for(const input of all('.requestOption input'))input.checked=false
  }
 }
 $('[data-do="card:submit"]').disabled=!canSubmit(card)
})
function cardAction(action){
 const d=current(),chat=openChat(),card=chat.card
 if(action==='fold')card.folded=!card.folded
 if(action==='back')card.step=0
 if(action==='submit'&&!canSubmit(card))return
 if(action==='fold'||action==='back'||(action==='submit'&&card.kind==='question'&&!card.step)){
  if(action==='submit')card.step++
  $('.requestCard').outerHTML=requestCard(card)
  $(action==='fold'?'[data-do="card:fold"]':'.requestOption input').focus({preventScroll:true})
  return
 }
 const permission=card.kind==='permission'
 const answer=permission?decisions[card.choice]:action==='skip'?'跳过问题':questions.map((q,i)=>
  [...card.answers[i].map(n=>q.options[n][0]),card.custom[i].trim()].filter(Boolean).join('、')).join('\n')
 const target=selected?'打开首页预览':'保存启动画面预览'
 const result=permission?`演示结果：${card.choice===2?'已拒绝':'已允许'}${target}。`:action==='skip'?'已跳过这组问题。':'已收到你的预览要求。'
 chat.lines.push({q:permission?`${target} · ${answer}`:answer,a:result})
 if(permission&&selected)d.pending=0
 delete chat[card.kind]
 delete chat.card
 render()
 $('.compose textarea').focus({preventScroll:true})
}
