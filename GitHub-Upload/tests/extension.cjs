/*
 * Uses a temporary Chromium profile. All HTTPS requests are fulfilled locally.
 * No user account, extension overrides, traffic to ChatGPT or API key required.
 */
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const {pathToFileURL} = require("node:url");
const { chromium } = require("playwright");
const folder = path.resolve(__dirname, "../PangWen");
const output = path.join(__dirname, "previews");
fs.mkdirSync(output, { recursive: true });

const original = 'https://chatgpt.com/c/original';
const target = 'https://chatgpt.com/?temporary-chat=true';
const styles = '<meta charset="utf-8"><style>' +
  'body{margin:0;color:#202123;background:white;font:16px/1.9 "Microsoft YaHei UI",sans-serif}' +
  'main{margin:auto;max-width:720px;padding:22px} h1,h2{font-weight:600;line-height:1.6} h2{font-size:22px}' +
  'nav{font-size:13px;color:#65716e} #prompt-textarea,textarea{padding:14px;border:1px solid #d8d8d8;' +
  'border-radius:18px;font:15px/1.6 "Microsoft YaHei UI";margin-top:22px;width:90%;min-height:70px;outline:none;}' +
  '</style>';

const source = styles + '<nav>测试页</nav><main><div style="height:1100px"></div>' +
  '<article data-message-author-role="assistant"><h2>怎样从振动信号里找出故障频率？</h2>' +
  '<p>先把时域信号转换到频域。<span id="term">傅里叶变换</span>能把复杂的波形分解成不同频率的分量。</p>' +
  '<p style="margin-top:72px">如果转速随时间变化，可以结合<span id="other">阶次分析</span>来观察与转速相关的成分。</p>' +
  '<p id="secret">SOURCE_ONLY_438</p></article>' +
  '<div id="prompt-textarea" contenteditable="true">尚未发送的草稿 / draft 3715</div>' +
  '<div style="height:1400px"></div></main>';
function destination(kind) {
  const headings = {
    normal: '<header><button aria-pressed="false"><span>临时聊天</span></button></header><h1>有什么可以帮你？</h1>',
    english: '<button aria-label="Turn off temporary chat">Toggle</button>',
    personalized: '<h1>临时聊天</h1><button role="radio" aria-checked="true">个性化</button>',
    plain: '<div><span>临时聊天</span></div>',
    textarea: '<h2>Temporary Chat</h2>',
    missing: '<h1>临时聊天</h1>',
  };
  const editor = kind === 'textarea' ? '<textarea id="prompt-textarea"></textarea>' :
    kind === 'missing' ? '' : '<div class="ProseMirror" id="prompt-textarea" contenteditable="true">' +
    (kind === 'draft' ? '已有的临时草稿' : '<p><br></p>') + '</div>';
  return styles + '<main>' + (headings[kind] ?? '<h1>临时聊天</h1>') + editor +
    '<button id="send">发送</button></main><script>window.sent=0;' +
    'document.getElementById("send").onclick=()=>window.sent++;' +
    'document.addEventListener("keydown",e=>{if(e.key==="Enter")window.sent++;});' +
    (kind==='paste' ? 'document.addEventListener("paste",e=>{e.preventDefault();window.pasted=e.clipboardData.types;e.target.innerText=e.clipboardData.getData("text/plain")})' : '') +
    '</script>';
}

// Drive the real buttons through the browser's DOM inspector, including closed
// shadow roots, without patching the extension or injecting any test hooks.
async function shadow(page, hostName) {
  const session = await page.context().newCDPSession(page);
  try {
    const { root } = await session.send('DOM.getDocument', { depth: -1, pierce: true });
    const children = node => [...node.children || [], ...node.shadowRoots || []];
    const all = node => [node, ...children(node).flatMap(all)];
    const host = all(root).find(n => {
      const index = n.attributes?.indexOf('data-pangwen') ?? -1;
      return index !== -1 && n.attributes[index+1] === hostName;
    });
    if (!host) return {text:"",buttons:[]};
    const nodes = all(host);
    const text = n => all(n).filter(x=>x.nodeType===3).map(x=>x.nodeValue).join("");
    const buttons = [];
    for (const n of nodes.filter(n => n.nodeName === 'BUTTON')) {
      const {model} = await session.send('DOM.getBoxModel', {nodeId:n.nodeId}).catch(()=>({}));
      if (!model) continue;
      const [x1, y1,,,x2,y2] = model.border;
      buttons.push({ label: text(n) || n.attributes[n.attributes.indexOf('aria-label')+1],
        x: (x1+x2)/2, y: (y1+y2)/2 });
    }
    return {text:text(nodes.find(n=>n.nodeName==='SECTION')),buttons};
  } finally {
    await session.detach();
  }
}

async function click(page, text, host="selection") {
  const state = await shadow(page, host);
  const button = state.buttons.find(b=>b.label===text);
  assert.ok(button, 'Missing ' + text + ' in ' + JSON.stringify(state));
  if (process.env.DEBUG_PANGWEN) console.log("click",button,await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.outerHTML.slice(0,150),button));
  await page.mouse.click(button.x, button.y);
}

async function select(page, selector="#term") {
  await page.locator(selector).evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.waitForTimeout(200);
}

async function input(page) {
  return page.locator('#prompt-textarea').evaluate(el=>el.value ?? el.innerText);
}

async function waitFilled(page, text) {
  await page.waitForFunction(query=>{
    const el=document.querySelector('#prompt-textarea');
    return (el?.value ?? el?.innerText ?? "").includes(query);
  },text,{timeout:5000});
  await page.waitForTimeout(330);
  assert.ok((await shadow(page,'guide')).text.includes("已填好"),'Missing success notice');
  assert.equal(await page.evaluate(()=>window.sent),0);
}

async function run() {
  const ctx = await chromium.launchPersistentContext("", {
    executablePath: process.env.CHROMIUM_PATH, channel: process.env.CHROMIUM_PATH ? undefined : 'chromium',
    headless:true, viewport:null, locale:'zh-CN',
    args:['--disable-extensions-except='+folder,'--load-extension='+folder,'--window-size=1240,900']
  });
  ctx.setDefaultTimeout(6000);
  const errors = [];
  if (process.env.DEBUG_PANGWEN) ctx.on("console",m=>console.log('browser',m.text()));
  function watch(page) { page.on("pageerror", e => errors.push(e.message)); }
  ctx.on("page", watch);
  try {
    let scenario = "temporary";
    const requests = [];
    await ctx.route(/^https?:\/\//, route => {
      const url = route.request().url();
      requests.push(url);
      if (url===original) return route.fulfill({contentType:"text/html",body:source});
      if (url===target) return route.fulfill({contentType:"text/html",body:destination(scenario)});
      return route.fulfill({status:404,body:""});
    });
    const worker = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent("serviceworker");
    const extensionURL = worker.url().replace('worker.js','popup.html');
    console.log("Loaded",worker.url());
    const page = ctx.pages()[0];
    watch(page);
    await page.goto(original);
    await page.evaluate(()=>scrollTo(0,1040));
    await page.waitForTimeout(100);
    const position = await page.evaluate(()=>scrollY);
    const box = await page.locator("#term").boundingBox();
    await page.mouse.move(box.x+1,box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width-1,box.y+box.height/2,{steps:12});
    await page.mouse.up();
    await page.waitForTimeout(250);
    assert.equal(await page.evaluate(()=>getSelection().toString()),'傅里叶变换');
    const primary = await worker.evaluate(async ()=>{
      const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
      return chrome.tabs.sendMessage(tab.id,{type:"readSelection"});
    });
    assert.equal(primary,"傅里叶变换");
    assert.equal((await shadow(page,"selection")).buttons.length,2);
    const preview = await page.screenshot({path:path.join(output,"selection.png"),clip:{x:Math.max(0,(await page.evaluate(()=>innerWidth))/2-380),y:90,width:700,height:174}});
    fs.writeFileSync(path.resolve(folder,"../划词示例.png"),preview);
    await click(page,"更多问法");
    assert.equal((await shadow(page,"selection")).buttons.length,5);
    await page.keyboard.press("Escape");
    assert.equal((await shadow(page,"selection")).buttons.length,0);
    await select(page,"#prompt-textarea");
    assert.equal((await shadow(page,"selection")).buttons.length,0);
    await select(page,"nav");
    assert.equal((await shadow(page,"selection")).buttons.length,0);
    console.log("PASS selection menu, Escape, no trigger in composer or navigation");
    console.log("PASS mouse drag and toolbar selection readback");

    async function launch(kind, action="小窗解释", selector="#term") {
      scenario = kind;
      await page.bringToFront();
      await select(page,selector);
      if (action !== "小窗解释") await click(page,"更多问法");
      const started = ctx.waitForEvent("page");
      await click(page,action);
      if (process.env.DEBUG_PANGWEN) {
        await page.waitForTimeout(350);
        console.log("after", await shadow(page,"selection"), await shadow(page,"notice"), await worker.evaluate(()=>chrome.windows.getAll()), errors);
      }
      const tab = await started;
      await tab.waitForURL(target);
      await tab.locator('[data-pangwen="guide"]').waitFor({state:'attached'});
      return tab;
    }
    const first = await launch('temporary');
    await waitFilled(first,'傅里叶变换');
    assert.match(await input(first),/一句话/);
    assert.doesNotMatch(await input(first),/SOURCE_ONLY_438|3715|阶次分析/);
    assert.equal(page.url(),original);
    assert.equal(await page.evaluate(()=>scrollY),position);
    assert.equal(await page.evaluate(()=>getSelection().toString()),'傅里叶变换');
    assert.equal(await input(page),'尚未发送的草稿 / draft 3715');
    const windows = await worker.evaluate(()=>chrome.windows.getAll());
    assert.ok(windows.some(win=>win.type==='popup'));
    console.log("PASS real popup, unmodified URL / scroll position / draft, selection only, no auto-send");

    const second = await launch('english','相关概念','#other');
    await waitFilled(second,'阶次分析');
    assert.match(await input(second),/学习顺序/);
    assert.doesNotMatch(await input(second),/傅里叶变换/);
    assert.doesNotMatch(await input(first),/阶次分析/);
    await first.close();
    await second.reload();
    await second.waitForTimeout(400);
    assert.equal((await input(second)).trim(),"");
    assert.equal((await shadow(second,"guide")).buttons.length,0);
    await second.close();
    console.log("PASS two independent questions, English temporary mode, no replay on reload");

    const regular = await launch("normal");
    await regular.waitForTimeout(2350);
    assert.equal((await input(regular)).trim(),"");
    assert.match((await shadow(regular,"guide")).text,/未识别到临时标识/);
    await click(regular,"查看问题","guide");
    await regular.locator("h1").evaluate(node=>node.innerText="临时聊天");
    await waitFilled(regular,"傅里叶变换");
    await regular.close();
    console.log("PASS ignored URL-only signal and off toggle, filled after manual switch");

    const personal = await launch("personalized");
    await personal.waitForTimeout(2320);
    assert.equal((await input(personal)).trim(),"");
    assert.match((await shadow(personal,"guide")).text,/请先选择/);
    await personal.locator("button[role=radio]").evaluate(el=>el.setAttribute("aria-checked","false"));
    await waitFilled(personal,"傅里叶变换");
    await personal.close();
    console.log("PASS detected active personalization, waited for change");

    const draft = await launch("draft");
    await draft.waitForTimeout(1400);
    assert.equal(await input(draft),"已有的临时草稿");
    assert.match((await shadow(draft,"guide")).text,/已保留/);
    await draft.close();
    const missing = await launch("missing");
    await missing.waitForTimeout(2400);
    assert.match((await shadow(missing,"guide")).text,/复制问题/);
    await missing.close();
    console.log("PASS draft protection and manual fallback without known input");

    const direct = await launch('plain','直接提问');
    await waitFilled(direct,'傅里叶变换');
    assert.equal((await input(direct)).trim(),"傅里叶变换");
    await direct.close();
    const example = await launch('textarea','举个例子');
    await waitFilled(example,'傅里叶变换');
    assert.match(await input(example),/实际的例子/);
    await example.close();
    console.log("PASS direct mode, example mode, textarea and contenteditable");

    scenario = "paste";
    await page.bringToFront();
    await select(page);
    const [pasteTab] = await Promise.all([
      ctx.waitForEvent("page"),
      worker.evaluate(async ()=>{
        const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
        return chrome.tabs.sendMessage(tab.id,{type:"shortcut"});
      })
    ]);
    await pasteTab.waitForURL(target);
    await waitFilled(pasteTab,"傅里叶变换");
    assert.deepEqual(await pasteTab.evaluate(()=>window.pasted),["text/plain"]);
    await pasteTab.close();
    console.log("PASS shortcut message and plain text editor paste handler");

    const toolbar = await ctx.newPage();
    await toolbar.goto(extensionURL);
    await toolbar.locator('#question').fill("傅里叶变换");
    await toolbar.getByText('通俗解释').click();
    await toolbar.locator("body").screenshot({path:path.join(output,"toolbar.png")});
    await toolbar.emulateMedia({colorScheme:"dark"});
    await toolbar.locator("body").screenshot({path:path.join(output,"toolbar-dark.png")});
    await toolbar.locator("#question").fill("x".repeat(12001));
    assert.ok(await toolbar.locator("#submit").isDisabled());
    await toolbar.getByText("清空").click();
    assert.match(await toolbar.locator("#submit").innerText(),/空白/);
    await toolbar.locator('#question').fill("怎样理解相位差？");
    await toolbar.getByText('直接提问').click();
    scenario = "temporary";
    const [third]=await Promise.all([ctx.waitForEvent("page"),toolbar.locator("#submit").click()]);
    await third.waitForURL(target);
    await waitFilled(third,"相位差");
    assert.equal((await input(third)).trim(),"怎样理解相位差？");
    await third.close();
    const guide = await ctx.newPage();
    await guide.goto(pathToFileURL(path.resolve(folder, "../安装指南.html")).href);
    assert.equal(await guide.locator('#path').inputValue(),folder);
    assert.ok(await guide.locator('img').evaluateAll(els=>els.every(e=>e.naturalWidth>0)));
    assert.equal(await guide.locator('main').evaluate(e=>e.scrollWidth>e.clientWidth),false);
    await guide.screenshot({path:path.join(output,"guide.png"),fullPage:true});
    await guide.close();
    console.log("PASS installation guide folder path, images and layout");
    assert.ok(requests.every(url=>[target,original,'https://chatgpt.com/favicon.ico'].includes(url)),JSON.stringify(requests));
    assert.equal(await worker.evaluate(()=>pending.size),0);
    assert.deepEqual(errors,[]);
    console.log("PASS toolbar, length limit, no unexpected requests or pending transfers");
  } finally {
    await ctx.close();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});
