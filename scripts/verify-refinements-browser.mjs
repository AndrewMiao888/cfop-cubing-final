import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
import cube from '../app/lib/cube-model.js'
const url=process.argv[2]||'http://127.0.0.1:4180'
const server=process.argv[2]?null:spawn(process.execPath,['.output/server/index.mjs'],{env:{...process.env,HOST:'127.0.0.1',PORT:'4180'},stdio:'ignore'})
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'})
const page=await browser.newPage({viewport:{width:1440,height:1000}}), errors=[]
page.on('pageerror',e=>errors.push(e.message))
const nav=async name=>{if(await page.locator('.timer-tools-button').count()){await page.locator('.timer-tools-button').click();await page.locator('.timer-tool-menu button').filter({hasText:'Learning studio'}).click()}await page.locator('.side-nav button').filter({hasText:name}).click()}
try{
  for(let i=0;i<80;i++){try{if((await fetch(url)).ok)break}catch{}await new Promise(r=>setTimeout(r,250))}
  await page.goto(url,{waitUntil:'networkidle'})
  await nav('Method algorithms')
  assert.equal(await page.locator('.method-index-tabs button').count(),5)
  for(const method of ['Beginner','Roux','ZZ','Petrus']){
    await page.locator('.method-index-tabs button').filter({hasText:method}).click()
    assert((await page.locator('.method-sheet').count())>=4)
    assert((await page.locator('.method-alg-row').count())>0)
  }
  await page.screenshot({path:'.screenshots/method-reference-desktop.png',fullPage:true})
  await nav('Complete guides')
  await page.locator('.guide-contents button').filter({hasText:'Keyhole solutions'}).click()
  assert.equal(await page.locator('.keyhole-case').count(),9)
  await page.getByRole('button',{name:'Insert edge · corner already solved',exact:true}).click()
  await page.getByRole('group',{name:'Keyhole target slot'}).getByRole('button',{name:'BR',exact:true}).click()
  assert((await page.locator('.keyhole-case h4').allTextContents()).every(s=>s.startsWith('BR edge')))
  await page.screenshot({path:'.screenshots/keyhole-reference-desktop.png',fullPage:true})
  await page.getByRole('button',{name:'Open & edit this study',exact:true}).first().click()
  assert.equal(await page.locator('.slot-group-heading b').textContent(),'BR')
  assert((await page.locator('#guide-setup').inputValue()).length>0)
  await page.getByRole('button',{name:'Check algorithm',exact:true}).click()
  await page.getByText(/Verified: the algorithm meets/i).waitFor()
  await page.getByRole('button',{name:'Save case changes',exact:true}).click()
  await page.getByRole('button',{name:'Close case',exact:true}).click()
  await page.reload({waitUntil:'networkidle'})
  await nav('My collection')
  assert((await page.locator('.case-card h3').allTextContents()).some(s=>s.startsWith('BR edge')))
  await nav('Algorithm library')
  await page.locator('.filter-tabs').getByRole('button',{name:'F2L',exact:true}).click()
  await page.locator('.guide-case-open').first().click()
  assert.deepEqual(await page.locator('.slot-group-heading b').allTextContents(),['FR','FL','BR','BL'])
  await page.getByLabel('Solution slot',{exact:true}).selectOption('BR')
  assert.deepEqual(await page.locator('.slot-group-heading b').allTextContents(),['BR'])
  assert((await page.locator('.reference-solution textarea').count())>0)
  await page.getByRole('button',{name:'Close case',exact:true}).click()
  await nav('Guided solver')
  await page.getByRole('button',{name:'Face by face',exact:true}).click()
  const input=cube.facelets(cube.apply(cube.solved(),"R U R' U'")), faceNames={U:'top',D:'bottom',R:'right',L:'left',F:'front',B:'back'}, colors={U:'yellow',D:'white',R:'orange',L:'red',F:'green',B:'blue'}
  for(const face of ['F','R','B','L','U','D']){
    await page.getByRole('button',{name:`Show ${faceNames[face]} face`,exact:true}).click()
    assert(await page.locator(`[data-face-sticker="${face}4"]`).isDisabled())
    for(let index=0;index<9;index++)if(index!==4){
      await page.getByRole('button',{name:`Paint ${colors[input[face][index]]}`,exact:true}).click()
      await page.locator(`[data-face-sticker="${face}${index}"]`).click()
    }
  }
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('cubeflow-solver-v1'))),input)
  await page.getByText('This cube is solvable',{exact:true}).waitFor()
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
  await page.screenshot({path:'.screenshots/face-painter-desktop.png',fullPage:true})
  await page.getByRole('button',{name:'Paint in 3D',exact:true}).click()
  await page.getByRole('checkbox',{name:'Rotate only · pause sticker painting',exact:true}).check()
  assert.equal(await page.locator('.solver-3d-card .cube-3d [role="button"]').count(),0)
  await page.getByRole('checkbox',{name:'Rotate only · pause sticker painting',exact:true}).uncheck()
  await page.setViewportSize({width:390,height:844})
  assert((await page.locator('.mobile-dock button:visible').count()) >= 8)
  await page.locator('.mobile-dock button').filter({hasText:'Method algorithms'}).click()
  await page.evaluate(()=>window.scrollTo(0,1000))
  const dock=await page.locator('.mobile-dock').boundingBox(), topbar=await page.locator('.topbar').boundingBox()
  assert(dock.y+dock.height<=845&&dock.y>600)
  assert.equal(Math.round(topbar.y),0)
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Mobile layout must not overflow')
  await page.locator('.mobile-dock button').filter({hasText:'Guided solver'}).click()
  await page.getByRole('button',{name:'Face by face',exact:true}).click()
  await page.screenshot({path:'.screenshots/face-painter-mobile.png',fullPage:true})
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
  const ssr=await browser.newContext({javaScriptEnabled:false,viewport:{width:1000,height:750}}), boot=await ssr.newPage()
  await boot.goto(url,{waitUntil:'domcontentloaded'})
  assert(await boot.locator('.boot-screen-logo').isVisible())
  await boot.screenshot({path:'.screenshots/cubeflow-loading.png'})
  await ssr.close()
  assert.deepEqual(errors,[])
  console.log('Verified method index, keyhole edits and persistence, all 48 face-painter stickers, 3D mode, persistent mobile navigation, no overflow and SSR loading logo.')
}finally{await browser.close();server?.kill()}
