import assert from 'node:assert/strict'
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { chromium } from 'playwright'
const url=process.argv[2]||'http://127.0.0.1:4174'
const server=process.argv[2]?null:spawn(process.execPath,['.output/server/index.mjs'],{env:{...process.env,PORT:'4174',HOST:'127.0.0.1'},stdio:'ignore'})
for(let i=0;i<60;i++){try{if((await fetch(url)).ok)break}catch{}await new Promise(r=>setTimeout(r,250))}
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'})
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true,reducedMotion:'reduce'})
const errors=[];page.on('pageerror',e=>errors.push(e.message))
const enterStudio=async()=>{if(await page.locator('.timer-tools-button').count()){await page.locator('.timer-tools-button').click();await page.locator('.timer-tool-menu button').filter({hasText:'Learning studio'}).click()}}
const library=async()=>{await enterStudio();await page.locator('.side-nav button').filter({hasText:'Algorithm library'}).click()}
const filter=async name=>page.locator('.filter-tabs').getByRole('button',{name,exact:true}).click()
const dialog=page.getByRole('dialog')
try{
 await page.goto(url,{waitUntil:'networkidle'});await library()
 assert.equal(await page.locator('.case-card').count(),155)
 assert.equal(await page.locator('.case-card .cube-3d').count(),77)
 await filter('F2L');await page.locator('.guide-case-open').first().click()
 assert.equal(await dialog.getByRole('heading',{name:'Right pair',exact:true}).count(),1)
 const colors=await dialog.locator('[data-sticker] polygon').evaluateAll(es=>[...new Set(es.map(e=>e.getAttribute('fill')))].sort())
 assert.deepEqual(colors,['#0000ff','#777777','#ee0000','#ffffff'])
 assert.equal(await dialog.locator('[data-sticker="U4"] polygon').getAttribute('fill'),'#777777')
 assert.equal(await page.locator('#guide-setup').inputValue(),"R U R' U'")
 await page.screenshot({path:'.screenshots/reference-f2l-default.png'})
 await page.getByRole('button',{name:'Check algorithm',exact:true}).click()
 assert.match(await page.locator('.studio-save-bar').textContent(),/Verified:/)
 await page.getByLabel('Solution slot',{exact:true}).selectOption('BL')
 assert.equal(await page.locator('.reference-solution').count(),2)
 await page.locator('.reference-solution').first().getByRole('button',{name:'Use',exact:true}).click()
 await page.getByRole('button',{name:'Check algorithm',exact:true}).click()
 assert.match(await page.locator('.studio-save-bar').textContent(),/Verified:/)
 const edited="y2 U2 L U2 L' U U'"
 await page.locator('.reference-solution textarea').first().fill(edited)
 await page.locator('.reference-solution').first().getByRole('button',{name:'Use',exact:true}).click()
 await page.getByRole('button',{name:'Save case changes',exact:true}).click()
 await page.reload({waitUntil:'networkidle'});await library();await filter('F2L');await page.locator('.guide-case-open').first().click()
 assert.equal(await page.locator('#studio-algorithm').inputValue(),edited)
 await page.getByLabel('Solution slot',{exact:true}).selectOption('BL')
 assert.equal(await page.locator('.reference-solution textarea').first().inputValue(),edited)
 const dl=page.waitForEvent('download');await page.getByRole('button',{name:'Download this case as PDF'}).click();await(await dl).saveAs('.screenshots/reference-f2l.pdf')
 await page.setViewportSize({width:390,height:844})
 await page.locator('.reference-solutions-heading').scrollIntoViewIfNeeded()
 assert.equal(await dialog.evaluate(e=>e.scrollWidth>e.clientWidth+1),false)
 await page.screenshot({path:'.screenshots/reference-solutions-mobile.png'})
 await page.setViewportSize({width:1440,height:1000});await page.getByRole('button',{name:'Close case',exact:true}).click()
 await filter('OLL')
 assert.equal(await page.locator('.guide-case-row').count(),57)
 assert.deepEqual((await page.locator('.guide-case-row [data-sticker] rect').evaluateAll(es=>[...new Set(es.map(e=>e.getAttribute('fill')))])).sort(),['#454545','#ffff00'])
 await page.screenshot({path:'.screenshots/reference-oll-library.png'})
 await filter('PLL');await page.locator('.guide-case-open').first().click()
 assert.equal(await page.getByLabel('Final AUF',{exact:true}).inputValue(),'U2')
 await page.getByRole('button',{name:'Check algorithm',exact:true}).click()
 assert.match(await page.locator('.studio-save-bar').textContent(),/Verified:/)
 assert.equal(await dialog.locator('[data-sticker="F1"] rect').getAttribute('fill'),'#00bb00')
 await dialog.evaluate(e=>e.scrollTop=0);await page.screenshot({path:'.screenshots/reference-pll-default.png'})
 await page.getByLabel('Final AUF',{exact:true}).selectOption('U')
 await page.getByRole('button',{name:'Save case changes',exact:true}).click()
 await page.reload({waitUntil:'networkidle'});await library();await filter('PLL');await page.locator('.guide-case-open').first().click()
 assert.equal(await page.getByLabel('Final AUF',{exact:true}).inputValue(),'U')
 // A legacy personalization must survive the catalog update byte-for-byte.
 const legacy={diagram:{faces:{U:Array(9).fill('U'),R:Array(9).fill('R'),F:Array(9).fill('F'),D:Array(9).fill('D'),L:Array(9).fill('L'),B:Array(9).fill('B')},rotation:2,arrows:[],palette:{},labels:true,focus:false},algorithm:"R U R' U'",notes:'My existing notes',tutorial:'My existing tutorial',videoUrl:''}
 await page.evaluate(value=>{const s=JSON.parse(localStorage.getItem('cubeflow-studio-v1'));s.casePersonalizations['f2l-2']=value;s.preferredAlgorithms['f2l-2']=value.algorithm;s.favoriteCases.push('f2l-2');localStorage.setItem('cubeflow-studio-v1',JSON.stringify(s))},legacy)
 await page.reload({waitUntil:'networkidle'})
 assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('cubeflow-studio-v1')).casePersonalizations['f2l-2']),legacy)
 assert.deepEqual(errors,[])
 console.log('Reference browser checks passed: 155 cases, guide colors and setup, slot editing and reload, PLL AUF, PDF, mobile and legacy saved cases.')
}finally{await browser.close();server?.kill()}
