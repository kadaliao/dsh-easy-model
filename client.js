window.__ModuleLoader__.load({
  id: '@kadaliao/dsh-easy-model',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef, useState } = React;

    const NS = 'easy-model';
    // This client half's version; test/updates.test.mjs keeps it equal to package.json.
    const VERSION = '0.3.0';
    let About = null;
    const PANEL_ID = 'easy-model';
    const BASE = '/__dsh_easy_model';
    const TOOLS = ['local_image', 'local_video'];
    const RATIOS = { '1:1': [1, 1], '3:4': [3, 4], '4:3': [4, 3], '9:16': [9, 16], '16:9': [16, 9] };
    const LIVE = new Set(['queued', 'running']);
    const isLive = (it) => LIVE.has(it?.status);

    const C = {
      base: 'var(--dsw-alias-bg-base)',
      layer1: 'var(--dsw-alias-bg-layer-1)',
      layer2: 'var(--dsw-alias-bg-layer-2)',
      border: 'var(--dsw-alias-border-l2, rgba(127,127,127,.25))',
      primary: 'var(--dsw-alias-label-primary)',
      muted: 'var(--dsw-alias-label-secondary)',
      faint: 'var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary))',
      hover: 'var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.12))',
      brand: 'var(--dsw-alias-brand-primary, #4d6bfe)',
      // The brand colour turns near-white in the dark theme, so what sits on it takes the page's own colour.
      onBrand: 'var(--dsw-alias-bg-base, #fff)',
      error: 'var(--dsw-alias-state-error-primary, #f25a5a)',
    };

    const CSS = `
.em{height:100%;display:flex;flex-direction:column;min-height:0;color:${C.primary};background:${C.base};font-size:13.5px;line-height:1.5}
.em *{box-sizing:border-box}
.em button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
.em button:disabled{cursor:default;opacity:.45}
.em :is(button,a,textarea,input,select,[tabindex]):focus-visible{outline:2px solid ${C.brand};outline-offset:2px}
.em-head{display:flex;align-items:center;gap:12px;padding:14px 20px 12px;border-bottom:1px solid ${C.border};flex:none}
.em-head h1{font-size:15px;font-weight:600;margin:0}
.em-machine{color:${C.faint};font-size:12.5px;margin-left:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.em-body{flex:1;min-height:0;display:grid;grid-template-columns:minmax(290px,340px) minmax(0,1fr)}
.em-side{border-right:1px solid ${C.border};overflow:auto;padding:16px 20px 20px;display:flex;flex-direction:column;gap:16px}
.em-main{overflow:auto;padding:16px 20px 28px}
.em-page{overflow:auto;flex:1;padding:20px}
.em-page>div{max-width:760px;margin:0 auto}
.em-seg{display:flex;background:rgba(127,127,127,.14);border-radius:9px;padding:3px}
.em .em-seg button{flex:1;padding:5px 10px;border-radius:7px;color:${C.muted}}
.em .em-seg button[aria-pressed=true]{background:${C.base};color:${C.primary};font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.12)}
.em-field{display:flex;flex-direction:column;gap:7px}
.em-field>span{color:${C.muted};font-size:12.5px}
.em textarea,.em input,.em select{font:inherit;color:inherit;background:${C.layer1};border:1px solid ${C.border};border-radius:9px;padding:8px 10px;width:100%}
.em textarea{min-height:112px;resize:vertical;line-height:1.55}
.em-chips{display:flex;gap:5px;flex-wrap:wrap}
.em .em-chips button{border:1px solid ${C.border};border-radius:8px;padding:5px 7px;color:${C.muted};display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-size:13px}
.em .em-chips button:hover{background:${C.hover}}
.em .em-chips button[aria-pressed=true]{border-color:${C.brand};color:${C.primary}}
.em .em-chips button>span{overflow:hidden;text-overflow:ellipsis;max-width:210px}
.em input[type=range]{padding:0;border:0;background:none;accent-color:${C.brand};flex:1;min-width:60px}
.em-lora{display:flex;align-items:center;gap:8px;font-size:12.5px;color:${C.muted}}
.em-lora>b{font-weight:500;max-width:104px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.em-lora>output{width:34px;text-align:right;font-variant-numeric:tabular-nums}
.em .em-field textarea.is-short{min-height:58px}
.em-tabs{margin-bottom:18px;max-width:420px}
.em-find{display:flex;gap:8px;margin-bottom:12px}
.em-find input{flex:1;min-width:0}
.em-filters{display:flex;flex-wrap:wrap;gap:10px 14px;align-items:center;margin-bottom:10px}
.em-filters .em-seg button{font-size:13px;padding:4px 12px;white-space:nowrap}
.em-shelf{display:grid;grid-template-columns:repeat(auto-fill,minmax(168px,1fr));gap:14px;margin-top:16px}
.em .em-found{text-align:left;border-radius:12px;overflow:hidden;background:${C.layer2};display:flex;flex-direction:column}
.em .em-found:hover{background:${C.hover}}
.em-cover{aspect-ratio:4/3;display:flex;align-items:center;justify-content:center;color:${C.faint};background:rgba(127,127,127,.1);overflow:hidden}
.em-cover img{width:100%;height:100%;object-fit:cover;object-position:50% 15%;display:block}
.em-found>div:last-child{padding:9px 11px 11px;min-width:0}
.em-found b{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-weight:600;overflow-wrap:anywhere}
.em-repo{display:grid;grid-template-columns:200px minmax(0,1fr);gap:18px;margin:14px 0 18px}
.em-repo .em-cover{border-radius:12px;aspect-ratio:1}
.em-repo h2{font-size:16px;margin:0 0 4px;overflow-wrap:anywhere}
.em-file{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid ${C.border}}
.em-file>div{flex:1;min-width:0;overflow-wrap:anywhere}
.em-sub{font-size:13px;font-weight:600;margin:22px 0 10px}
.em-shape{border:1.5px solid currentColor;border-radius:2px;display:inline-block}
.em .em-go{background:${C.brand};color:${C.onBrand};font-weight:600;border-radius:10px;padding:10px 14px;text-align:center}
.em .em-btn{border:1px solid ${C.border};border-radius:8px;padding:5px 12px;white-space:nowrap}
.em .em-btn:hover:not(:disabled){background:${C.hover}}
.em .em-btn.is-main,.em .em-btn.is-main:hover:not(:disabled){background:${C.brand};border-color:${C.brand};color:${C.onBrand};font-weight:600}
.em :is(.em-go,.em-btn.is-main):hover:not(:disabled){opacity:.86}
.em .em-link{color:${C.muted};font-size:12.5px;text-decoration:underline;text-underline-offset:3px}
.em-note{color:${C.faint};font-size:12.5px}
.em-err{color:${C.error};font-size:12.5px;overflow-wrap:anywhere}
.em-refs{display:flex;gap:8px;flex-wrap:wrap}
.em-ref{position:relative;width:64px;height:64px}
.em-ref img{width:100%;height:100%;object-fit:cover;border-radius:8px;display:block}
.em .em-ref button{position:absolute;top:-6px;right:-6px;width:20px;height:20px;border-radius:50%;background:${C.primary};color:${C.base};line-height:18px;font-size:13px}
.em .em-drop{width:64px;height:64px;border:1px dashed ${C.border};border-radius:8px;color:${C.faint};font-size:22px}
.em .em-drop.is-over{border-color:${C.brand};color:${C.brand}}
.em-grid{columns:3 230px;column-gap:14px}
.em-card{break-inside:avoid;margin:0 0 14px;position:relative;border-radius:12px;overflow:hidden;background:${C.layer2}}
.em .em-card>button{display:block;width:100%}
.em-card img,.em-card video{display:block;width:100%;height:100%;object-fit:cover}
.em-live{position:absolute;inset:auto 0 0 0;padding:26px 12px 10px;color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.72));font-size:12.5px;display:flex;align-items:center;gap:10px}
.em-live span{flex:1;min-width:0}
.em .em-live button{color:#fff;text-decoration:underline;text-underline-offset:3px;width:auto}
.em-bar{height:4px;border-radius:2px;background:rgba(127,127,127,.28);overflow:hidden}
.em-bar i{display:block;height:100%;background:${C.brand};transition:width .4s}
.em-live .em-bar{position:absolute;left:0;right:0;bottom:0;border-radius:0}
.em-tag{position:absolute;top:8px;left:8px;background:rgba(0,0,0,.6);color:#fff;border-radius:6px;padding:1px 7px;font-size:11.5px;pointer-events:none}
.em-empty{height:100%;min-height:260px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:6px;color:${C.faint}}
.em-empty b{color:${C.primary};font-size:15px;font-weight:600}
.em-model{border:1px solid ${C.border};border-radius:12px;padding:14px 16px;margin-bottom:12px;display:flex;flex-direction:column;gap:9px}
.em-fit{font-size:11.5px;border-radius:5px;padding:1px 7px;border:1px solid ${C.border};color:${C.muted};white-space:nowrap}
.em-fit.is-good{border-color:transparent;background:rgba(22,140,90,.14);color:var(--dsw-alias-state-success-primary, #16a06a)}
.em-fit.is-no{border-color:transparent;background:rgba(242,90,90,.13);color:${C.error}}
.em-mac{display:flex;flex-direction:column;gap:2px;margin-bottom:18px;color:${C.muted}}
.em-mac b{color:${C.primary};font-size:15px}
.em-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.em-row>.em-grow{flex:1;min-width:140px}
.em-view{position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,.86);display:grid;grid-template-columns:minmax(0,1fr) 300px;color:#fff}
.em-view-stage{display:flex;align-items:center;justify-content:center;padding:28px;min-width:0;min-height:0}
.em-view-stage :is(img,video){max-width:100%;max-height:100%;border-radius:8px}
.em-view-info{background:${C.base};color:${C.primary};padding:20px;overflow:auto;display:flex;flex-direction:column;gap:14px}
.em-view-info p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text}
.em-acts{display:flex;flex-direction:column;gap:7px}
.em .em-acts button{text-align:left}
.em-chat{display:flex;flex-wrap:wrap;gap:10px;padding:6px 0 10px}
.em-chat :is(img,video){max-width:100%;max-height:460px;border-radius:12px;display:block}
@media (max-width:820px){.em-repo{grid-template-columns:1fr}.em-repo .em-cover{display:none}.em-body{grid-template-columns:1fr;overflow:auto}.em-side{border-right:0;border-bottom:1px solid ${C.border};overflow:visible}.em-main{overflow:visible}.em-machine{display:none}.em-view{grid-template-columns:1fr;grid-template-rows:minmax(0,1fr) auto}.em-view-info{max-height:44vh}}
@media (prefers-reduced-motion:reduce){.em-bar i{transition:none}}
`;

    const DICTIONARY = {
      en: {
        title: 'Local Studio', image: 'Picture', video: 'Video', models: 'Models', back: 'Back to the studio',
        promptImage: 'What should it look like? Subject, style, light, composition…', promptVideo: 'One continuous shot: who, how they move, the camera, the light…',
        promptEdit: 'What to change in the picture, and what to keep…',
        refsImage: 'Pictures to edit or draw from', refVideo: 'First frame (optional)', addPicture: 'Add a picture', removePicture: 'Remove this picture',
        ratio: 'Shape', ratioRef: 'Shape: close to the first frame works best', size: 'Size', small: 'Small, fast', standard: 'Standard', large: 'Large, slow', count: 'How many', seconds: 'Length', sec: '{n} s',
        model: 'Model', more: 'More settings', less: 'Fewer settings', seed: 'Seed (empty for random)', steps: 'Steps', cfg: 'How closely to follow the words (CFG)', negative: 'What to avoid (negative prompt)', negativeOff: 'It counts only while CFG is above 1.',
        strength: 'Strength of {name}', addTrigger: 'Add its trigger word: {word}',
        make: 'Make it', makeAbout: 'Make it, {about}', about: 'about {time}', estimate: 'an estimated {time}', atMost: '{time} at most', min: '{n} min', secs: '{n} s',
        needModel: 'Install a model to start. It then works offline, with nothing sent anywhere.',
        emptyTitle: 'Nothing made yet', empty: 'Describe something on the left. What you make shows up here.',
        queued: 'Waiting', stopping: 'Stopping after this step', starting: 'Starting the engine', loading: 'Loading the model', conditioning: 'Reading your words', sampling: 'Drawing, step {a} of {b}', decoding: 'Finishing', cancel: 'Cancel',
        failed: 'Could not make it', interrupted: 'Harness closed before it finished', cancelled: 'Cancelled', again: 'Try again',
        animate: 'Set it moving', edit: 'Edit this picture', reuse: 'Use these words and settings', download: 'Download', reveal: 'Show in Finder', remove: 'Delete', removeSure: 'Click again to delete', close: 'Close',
        took: 'took {time}', seedIs: 'seed {n}', install: 'Install ({size})', resume: 'Continue ({size} left)', uninstall: 'Uninstall', uninstallSure: 'Click again to uninstall', installed: 'Installed', waiting: 'Waiting for the download before it',
        fetching: '{here} of {total}', left: '{time} left', verify: 'Checking the file', retry: 'Try again', source: 'Download from', modelscope: 'ModelScope', huggingface: 'Hugging Face',
        sourceNote: 'If one fails, the other is tried. Every file is checked against its known checksum.', installSure: 'Click again to install anyway',
        fitPick: 'Recommended', fit_good: 'Runs well', fit_slow: 'Runs, slowly', fit_no: 'Too much for this Mac', sample_image: 'A {size} picture: {about}', sample_video: 'A 2 second clip at {size}: {about}', sampleLater: 'How long it takes shows after the first picture', needs: 'uses up to {n} GB of memory',
        whyMemory: 'It needs {n} GB for itself, and macOS and your apps need several more.', whyTight: 'It nearly fills this Mac\'s memory. Close other large apps while it works.', whyDisk: 'Free up another {size} on the disk first.',
        cores: '{n} GPU cores', tally_good: '{n} of the models run well here', tally_slow: '{n} would be slow', tally_no: '{n} are too much for it', comma: ', ', listComma: ', ',
        free: '{n} GB free on disk', memory: '{n} GB memory', aboutKlein: 'Draws and edits, in four steps.', aboutZ: 'More photographic, better at Chinese text in the picture. Draws from words only.', aboutWan: 'Clips of one to five seconds from words or a first frame. No sound.',
        platform: 'Local Studio runs on Macs with Apple silicon.', chip: 'Local Studio needs a Mac with Apple silicon.', macos: 'Local Studio needs macOS 26 or later.', disk: 'Not enough disk space', offline: 'Cannot reach Harness', license: 'License', gone: 'This one was deleted.',
        tabPicks: 'Picks', tabCommunity: 'Community', tabMine: 'Added by me', lora: 'LoRA', whole: 'Model', find: 'Search', findHint: 'A style, a subject… or paste a link',
        findNote: 'What you search for goes to {site}. Every file is read before it is downloaded, to be sure a model here can use it.', finding: 'Searching…', foundNone: 'Nothing found. Try other words, or the other site.', downloads: '{n} downloads',
        backToFound: 'Back to the results', reading: 'Reading what its files are…', page: 'Its page', trigger: 'Trigger word: {word}', filesNone: 'There are no .safetensors or .gguf files to choose from.', filesMore: 'and {n} larger files, not shown',
        addFile: 'Add ({size})', haveFile: 'Added', forOther: 'Made for {name}, which this plugin does not run', notWhole: 'Not a LoRA or a complete model', rough: 'This file was compressed badly and its colours come out wrong. Pick another version.', unread: 'Could not be read just now', unreadWhy: 'Could not reach the server {site} keeps its files on. Try again in a while, or look for it on the other site.', isLora: 'LoRA for {family}', isModel: '{family} model',
        addTitle: 'Add your own', addHint: 'A link, or the path of a file on this Mac', addGo: 'Add', pickFile: 'Choose a file…', picking: 'Waiting for the file you choose…', addNote: 'LoRAs and models for {families}, as .safetensors or .gguf. A file on the same disk is cloned: it takes no extra space.',
        mineNone: 'Nothing added yet. Find something under Community, or add a file you have.', aboutAdded: '{family} model you added.', loraNeeds: 'Works with {family}, which is not installed yet.', loraFor: 'For {family}', copying: 'Copying the file', removeLora: 'Remove', removeLoraSure: 'Click again to remove',
        err_locked: 'Its owner asks people to sign in or agree to terms first. Download it on its page, then add the file here.', err_slowdown: 'The site asks to slow down. Try again in a minute.', err_network: 'Could not reach the site. Try again, or use the other one.', err_missing: 'There is nothing at that address.',
        err_unfit: 'No model here can use that file.', err_format: 'It has to be a .safetensors or .gguf file.', err_weights: 'That file is damaged, or is something else.', err_link: 'That is neither a link nor the path of a file.', err_disk: 'Not enough disk space', err_using: 'It is working right now. Wait for it to finish.', err_gone: 'The file is no longer in the model folder. Remove it here and add it again.',
        err_download: 'The download was cut off. Try again to carry on from where it stopped.', err_checksum: 'What arrived is not the file it should be. Try again to fetch it afresh.',
        dropType: 'Use a PNG, JPEG or WebP picture', noSound: 'No sound', modelNoRefs: '{name} draws from words only. Install FLUX.2 Klein to edit pictures.',
      },
      zh: {
        title: '本地创作', image: '图片', video: '视频', models: '模型', back: '回到创作',
        promptImage: '想画什么？主体、风格、光线、构图…', promptVideo: '描述一个连续镜头：谁、怎么动、镜头怎么走、什么光线…',
        promptEdit: '要改哪里，哪些保持不变…',
        refsImage: '参考图（改图或照着画）', refVideo: '首帧图（可选）', addPicture: '添加图片', removePicture: '移除这张图',
        ratio: '画幅', ratioRef: '画幅（和首帧接近时效果最好）', size: '尺寸', small: '小，快', standard: '标准', large: '大，慢', count: '张数', seconds: '时长', sec: '{n} 秒',
        model: '模型', more: '更多设置', less: '收起设置', seed: '种子（留空随机）', steps: '步数', cfg: '贴合描述的程度（CFG）', negative: '不想出现的东西（反向提示词）', negativeOff: 'CFG 大于 1 时才起作用。',
        strength: '{name} 的强度', addTrigger: '加上触发词：{word}',
        make: '生成', makeAbout: '生成，{about}', about: '约 {time}', estimate: '估计 {time}', atMost: '最多 {time}', min: '{n} 分钟', secs: '{n} 秒',
        needModel: '先装一个模型。装好后断网也能用，内容不会发到任何地方。',
        emptyTitle: '还没有作品', empty: '在左边写一句描述，做好的作品会出现在这里。',
        queued: '排队中', stopping: '做完这一步就停', starting: '正在启动引擎', loading: '正在读取模型', conditioning: '正在理解描述', sampling: '正在画，第 {a} / {b} 步', decoding: '正在收尾', cancel: '取消',
        failed: '没做出来', interrupted: 'Harness 关闭时还没做完', cancelled: '已取消', again: '再试一次',
        animate: '让它动起来', edit: '改这张图', reuse: '用这段描述和设置', download: '下载', reveal: '在访达中显示', remove: '删除', removeSure: '再点一次删除', close: '关闭',
        took: '用时 {time}', seedIs: '种子 {n}', install: '安装（{size}）', resume: '继续下载（还差 {size}）', uninstall: '卸载', uninstallSure: '再点一次卸载', installed: '已安装', waiting: '等前一个下载完',
        fetching: '{here} / {total}', left: '还要 {time}', verify: '正在校验文件', retry: '重试', source: '下载来源', modelscope: '魔搭', huggingface: 'Hugging Face',
        sourceNote: '一个来源失败会自动换另一个。每个文件都会核对校验和。', installSure: '再点一次，仍要安装',
        fitPick: '推荐', fit_good: '流畅', fit_slow: '能跑但慢', fit_no: '跑不动', sample_image: '画一张 {size} {about}', sample_video: '做 2 秒 {size} 视频{about}', sampleLater: '画过一次后显示用时', needs: '运行时最多占 {n} GB 内存',
        whyMemory: '它自己就要 {n} GB 内存，系统和其他应用还要几 GB，这台不够。', whyTight: '它会占掉这台 Mac 的大部分内存，生成时最好关掉其他大应用。', whyDisk: '磁盘还要再腾出 {size}。',
        cores: '{n} 核 GPU', tally_good: '{n} 个模型能流畅跑', tally_slow: '{n} 个能跑但慢', tally_no: '{n} 个跑不动', comma: '，', listComma: '、',
        free: '磁盘剩余 {n} GB', memory: '{n} GB 内存', aboutKlein: '能画也能改图，4 步出图。', aboutZ: '照片感更强，图里的中文更准。只能用文字画，不能改图。', aboutWan: '用文字或一张首帧图生成 1 到 5 秒的视频，没有声音。',
        platform: '本地创作只支持 Apple 芯片的 Mac。', chip: '本地创作需要 Apple 芯片的 Mac。', macos: '本地创作需要 macOS 26 或更高版本。', disk: '磁盘空间不够', offline: '连不上 Harness', license: '许可', gone: '这个作品已经删除。',
        tabPicks: '推荐', tabCommunity: '社区', tabMine: '我添加的', lora: 'LoRA', whole: '模型', find: '搜索', findHint: '风格、题材……也可以粘贴链接',
        findNote: '搜索词会发给{site}。下载前会先读文件头，确认这里的模型用得了。', finding: '正在搜索…', foundNone: '没找到。换个词，或者换另一个网站试试。', downloads: '{n} 次下载',
        backToFound: '回到搜索结果', reading: '正在看里面有哪些文件…', page: '原网页', trigger: '触发词：{word}', filesNone: '这里没有可选的 .safetensors 或 .gguf 文件。', filesMore: '还有 {n} 个更大的文件没有列出',
        addFile: '添加（{size}）', haveFile: '已添加', forOther: '是给 {name} 用的，这里跑不了', notWhole: '不是 LoRA，也不是完整的模型', rough: '这个文件压缩得不好，画出来会明显偏色，建议换一个版本。', unread: '这次没读出来', unreadWhy: '连不上{site}存放文件的服务器。过一会儿再试，或者去另一个网站找。', isLora: '{family} 的 LoRA', isModel: '{family} 模型',
        addTitle: '添加自己的', addHint: '粘贴链接，或这台 Mac 上的文件路径', addGo: '添加', pickFile: '选择文件…', picking: '等你选文件…', addNote: '支持 {families} 的 LoRA 和模型，格式是 .safetensors 或 .gguf。同一个磁盘上的文件用克隆的方式加进来，不多占空间。',
        mineNone: '还没有添加过。去「社区」里找，或者把已有的文件加进来。', aboutAdded: '你添加的 {family} 模型。', loraNeeds: '要配合 {family} 使用，还没安装。', loraFor: '配合 {family} 使用', copying: '正在复制文件', removeLora: '移除', removeLoraSure: '再点一次移除',
        err_locked: '作者要求先登录或同意条款。请在原网页下载，再把文件加进来。', err_slowdown: '网站提示请求太频繁，过一分钟再试。', err_network: '连不上这个网站。再试一次，或者换另一个。', err_missing: '这个地址没有东西。',
        err_unfit: '这里的模型都用不了这个文件。', err_format: '只支持 .safetensors 和 .gguf 文件。', err_weights: '文件损坏，或者不是模型文件。', err_link: '这不是链接，也不是文件路径。', err_disk: '磁盘空间不够', err_using: '它正在工作，等做完再试。', err_gone: '模型文件夹里已经没有这个文件了。请先在这里移除，再重新添加。',
        err_download: '下载断了。点重试会从断开的地方接着下。', err_checksum: '下载到的内容不对。点重试会重新下载。',
        dropType: '请用 PNG、JPEG 或 WebP 图片', noSound: '无声', modelNoRefs: '{name} 只能用文字画。要改图请安装 FLUX.2 Klein。',
      },
    };
    const fill = (text, params) => String(text).replace(/\{(\w+)\}/g, (_, k) => params?.[k] ?? '');
    const fallbackT = (key, params) => fill(DICTIONARY.en[key] ?? key, params);

    // --- talking to the Host ----------------------------------------------------------------------

    async function api(path, body) {
      const res = await fetch(`${BASE}/${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const reply = await res.json();
      if (!res.ok) throw Object.assign(new Error(reply.message ?? `HTTP ${res.status}`), { code: reply.code, what: reply.what });
      return reply;
    }
    /** What went wrong, in the user's language when the Host gave it a name. */
    const CUT_OFF = new Set(['stalled', 'short', 'http']);
    const wrong = (t, e) => (e.what ? t('forOther', { name: e.what }) : DICTIONARY.en[`err_${e.code}`] ? t(`err_${e.code}`) : CUT_OFF.has(e.code) ? `${t('err_download')} (${e.message})` : e.message);
    const fileUrl = (it) => `${BASE}/file/${it.id}`;

    /** One poll shared by everything on the page that shows the studio: quick while something is going on. */
    const store = { state: null, failed: false, listeners: new Set(), timer: null };
    async function refresh() {
      clearTimeout(store.timer);
      try {
        store.state = await api('state');
        store.failed = false;
      } catch {
        store.failed = true;
      }
      for (const fn of store.listeners) fn();
      if (store.listeners.size === 0) return;
      const busy = store.state?.items.some(isLive) || [...(store.state?.models ?? []), ...(store.state?.loras ?? [])].some((m) => ['waiting', 'running'].includes(m.install?.status));
      clearTimeout(store.timer);
      store.timer = setTimeout(refresh, document.hidden ? 5000 : busy ? 800 : 4000);
    }
    function useStudio() {
      const [, bump] = useState(0);
      useEffect(() => {
        const fn = () => bump((n) => n + 1);
        store.listeners.add(fn);
        void refresh();
        return () => {
          store.listeners.delete(fn);
          if (store.listeners.size === 0) clearTimeout(store.timer);
        };
      }, []);
      return store;
    }

    // --- words about numbers ----------------------------------------------------------------------

    const gb = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
    const timeText = (t, s) => (s >= 90 ? t('min', { n: Math.round(s / 60) }) : t('secs', { n: Math.max(1, Math.round(s)) }));
    /** How long a plan should take at the pace the Host worked out for this Mac (lib/fit.mjs); 0 when it cannot tell. */
    const guess = (pace, { area, frames = 1, steps, cfg = 1, refs = 0, count = 1 }) => (pace ? pace.load + pace.unit * (area / 1e6) * frames * steps * (cfg > 1 ? 2 : 1) * (1 + (pace.perRef ?? 0) * refs) * count : 0);
    const about = (t, pace, seconds) => t(pace.atMost ? 'atMost' : pace.measured ? 'about' : 'estimate', { time: timeText(t, seconds) });
    function stageText(t, it) {
      if (it.stopping) return t('stopping');
      if (it.status === 'queued') return t('queued');
      if (it.stage === 'sampling' && it.step) return t('sampling', { a: Math.min(it.step[1], it.step[0] + 1), b: it.step[1] });
      if (['vae_decode', 'tiling', 'encoding'].includes(it.stage)) return t('decoding');
      if (['loading', 'preparing', 'waiting'].includes(it.stage)) return t('loading');
      return t(it.stage === 'conditioning' ? 'conditioning' : 'starting');
    }

    // --- pieces -----------------------------------------------------------------------------------

    function Glyph(props) {
      const size = props?.size ?? 18;
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('rect', { x: 3, y: 5, width: 18, height: 14, rx: 3 }), h('path', { d: 'M10 9.2v5.6l4.8-2.8z' }), h('path', { d: 'M7 2.5v2.5M12 2.5v2.5M17 2.5v2.5M7 19v2.5M12 19v2.5M17 19v2.5' }));
    }
    const Bar = ({ value }) => h('div', { className: 'em-bar' }, h('i', { style: { width: `${Math.round(value * 100)}%` } }));

    function Chips({ label, options, value, onChange }) {
      return h('div', { className: 'em-field', role: 'group', 'aria-label': label }, h('span', null, label),
        h('div', { className: 'em-chips' }, options.map((o) => h('button', { key: o.id, type: 'button', 'aria-pressed': o.id === value, onClick: () => onChange(o.id) }, o.icon ?? null, o.label))));
    }
    const shape = (ratio) => {
      const [a, b] = RATIOS[ratio];
      const k = 12 / Math.max(a, b);
      return h('i', { className: 'em-shape', style: { width: a * k, height: b * k } });
    };

    /** A button that asks once more, in place, before it does something that cannot be undone. */
    function SureButton({ className, label, sure, onSure }) {
      const [asked, setAsked] = useState(false);
      useEffect(() => {
        if (!asked) return undefined;
        const timer = setTimeout(() => setAsked(false), 3500);
        return () => clearTimeout(timer);
      }, [asked]);
      return h('button', { type: 'button', className, style: asked ? { color: C.error } : undefined, onClick: () => (asked ? onSure() : setAsked(true)) }, asked ? sure : label);
    }

    /** A download or copy under way, or why it stopped. */
    function Going({ t, thing }) {
      const { install } = thing;
      if (!install) return null;
      if (install.error) return h('div', { className: 'em-err', role: 'alert' }, wrong(t, install.error));
      const left = thing.total - thing.here;
      return h(React.Fragment, null, h(Bar, { value: thing.here / thing.total }),
        h('div', { className: 'em-note' }, install.status === 'waiting' ? t('waiting') : install.phase === 'verify' ? t('verify') : install.phase === 'copy' ? t('copying')
          : [t('fetching', { here: gb(thing.here), total: gb(thing.total) }), install.rate > 0 ? `${gb(install.rate)}/s` : null, install.rate > 0 ? t('left', { time: timeText(t, left / install.rate) }) : null].filter(Boolean).join(' · ')));
    }
    const License = ({ t, page, license }) => (page ? h('a', { href: page, target: '_blank', rel: 'noreferrer', style: { color: 'inherit' } }, license ? `${t('license')} ${license}` : t('page')) : null);
    const familyName = (state, id) => state.families.find((f) => f.id === id)?.name ?? id;

    const ABOUT_KEYS = { 'flux2-klein-4b': 'aboutKlein', 'z-image-turbo': 'aboutZ', 'wan22-5b': 'aboutWan' };
    function ModelCard({ t, model, act, family = '' }) {
      const { install } = model;
      const going = install && install.status !== 'failed';
      const left = model.total - model.here;
      const { fit } = model;
      const gib = (bytes) => (bytes / 1024 ** 3).toFixed(1);
      const start = () => act('install', { model: model.id });
      const label = install ? t('retry') : model.here > 60e6 ? t('resume', { size: gb(left) }) : t('install', { size: gb(left) });
      return h('div', { className: 'em-model', 'data-em-model': model.id },
        h('div', { className: 'em-row' },
          h('div', { className: 'em-grow' }, h('b', null, model.name), h('span', { className: 'em-note' }, `  ${t(model.kind)}  `), h('span', { className: `em-fit is-${fit.verdict}` }, t(model.pick && fit.verdict === 'good' ? 'fitPick' : `fit_${fit.verdict}`))),
          going
            ? h('button', { type: 'button', className: 'em-btn', onClick: () => act('install/cancel', { model: model.id }) }, t('cancel'))
            : model.ready
              ? h(React.Fragment, null, h('span', { className: 'em-note' }, `${t('installed')} · ${gb(model.total)}`), h(SureButton, { className: 'em-btn', label: t('uninstall'), sure: t('uninstallSure'), onSure: () => act('uninstall', { model: model.id }) }))
              : fit.verdict === 'no'
                ? h(SureButton, { className: 'em-btn', label, sure: t('installSure'), onSure: start })
                : h('button', { type: 'button', className: `em-btn${fit.verdict === 'good' ? ' is-main' : ''}`, disabled: fit.short > 0, onClick: start }, label)),
        h('div', { className: 'em-note' }, model.added ? t('aboutAdded', { family }) : t(ABOUT_KEYS[model.id] ?? 'model'), ' ', h(License, { t, page: model.page, license: model.license })),
        h('div', { className: 'em-note', 'data-em-fit': fit.verdict }, [fit.verdict === 'no' ? null : fit.pace ? t(`sample_${model.kind}`, { size: `${fit.sample.width}×${fit.sample.height}`, about: about(t, fit.pace, fit.seconds) }) : model.added ? t('sampleLater') : null, t('needs', { n: gib(fit.memory) })].filter(Boolean).join(' · ')),
        fit.why.includes('memory') ? h('div', { className: 'em-err' }, t('whyMemory', { n: gib(fit.memory) })) : fit.why.includes('tight') ? h('div', { className: 'em-note' }, t('whyTight')) : null,
        model.rough ? h('div', { className: 'em-err' }, t('rough')) : null,
        fit.short > 0 && !model.ready && !going ? h('div', { className: 'em-err' }, t('whyDisk', { size: gb(fit.short) })) : null,
        h(Going, { t, thing: model }));
    }

    function LoraCard({ t, lora, state, act }) {
      const { install } = lora;
      const going = install && install.status !== 'failed';
      const family = familyName(state, lora.family);
      const usable = state.models.some((m) => m.family === lora.family && m.ready);
      return h('div', { className: 'em-model', 'data-em-lora': lora.id },
        h('div', { className: 'em-row' },
          h('div', { className: 'em-grow' }, h('b', { style: { overflowWrap: 'anywhere' } }, lora.name), h('span', { className: 'em-note' }, `  ${t('lora')} · ${gb(lora.total)}`)),
          going
            ? h('button', { type: 'button', className: 'em-btn', onClick: () => act('install/cancel', { model: lora.id }) }, t('cancel'))
            : h(React.Fragment, null,
                lora.ready ? null : h('button', { type: 'button', className: 'em-btn is-main', onClick: () => act('install', { model: lora.id }) }, install ? t('retry') : lora.here > 0 ? t('resume', { size: gb(lora.total - lora.here) }) : t('install', { size: gb(lora.total) })),
                h(SureButton, { className: 'em-btn', label: t('removeLora'), sure: t('removeLoraSure'), onSure: () => act('uninstall', { model: lora.id }) }))),
        h('div', { className: 'em-note' }, [t(usable ? 'loraFor' : 'loraNeeds', { family }), lora.trigger ? t('trigger', { word: lora.trigger }) : null].filter(Boolean).join(' · '), ' ', h(License, { t, page: lora.page, license: lora.license })),
        h(Going, { t, thing: lora }));
    }

    // --- finding and adding -----------------------------------------------------------------------

    function Cover({ hub, repo }) {
      const [bad, setBad] = useState(false);
      return h('div', { className: 'em-cover' }, bad ? h(Glyph, { size: 26 }) : h('img', { src: `${BASE}/cover/${hub}/${repo}`, alt: '', loading: 'lazy', onError: () => setBad(true) }));
    }
    const count = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(n));

    /** One repository: what it is, and which of its files can be used here. */
    function Repo({ t, at, state, onBack, onAdded }) {
      const [found, setFound] = useState(null);
      const [error, setError] = useState('');
      const [adding, setAdding] = useState('');
      const load = () => {
        let on = true;
        setError('');
        api('look', { hub: at.hub, repo: at.repo }).then((r) => on && setFound(r), (e) => on && setError(wrong(t, e)));
        return () => (on = false);
      };
      useEffect(load, [at.hub, at.repo]);
      const add = async (file) => {
        setAdding(file);
        setError('');
        try {
          await api('add', { hub: at.hub, repo: at.repo, file });
          await refresh();
          onAdded();
        } catch (e) {
          setError(wrong(t, e));
          setAdding('');
        }
      };
      const usable = (f) => f.role && f.family;
      const files = found ? [...found.files].sort((a, b) => (b.path === at.file) - (a.path === at.file) || Boolean(usable(b)) - Boolean(usable(a)) || Boolean(a.rough) - Boolean(b.rough)) : [];
      const says = (f) => (usable(f) ? t(f.role === 'lora' ? 'isLora' : 'isModel', { family: familyName(state, f.family) }) : f.name ? t('forOther', { name: f.name }) : t(f.unread === 'network' ? 'unread' : f.unread ? 'err_weights' : 'notWhole'));
      const here = (f) => f.have && [...state.models, ...state.loras].some((x) => x.id === f.have);
      return h('div', { 'data-em-repo': at.repo },
        h('button', { type: 'button', className: 'em-link', onClick: onBack }, t('backToFound')),
        h('div', { className: 'em-repo' }, h(Cover, at),
          h('div', null, h('h2', null, found?.title ?? at.repo.split('/')[1]), h('div', { className: 'em-note' }, at.repo),
            h('div', { className: 'em-note', style: { marginTop: 8 } }, h(License, { t, page: found?.page ?? '', license: found?.license })),
            found?.trigger ? h('div', { style: { marginTop: 8 } }, t('trigger', { word: found.trigger })) : null)),
        error ? h('div', { className: 'em-err', role: 'alert', style: { marginBottom: 10 } }, error, ' ', found ? null : h('button', { type: 'button', className: 'em-link', onClick: load }, t('retry'))) : null,
        found?.files.some((f) => f.unread === 'network') ? h('div', { className: 'em-err', role: 'alert', style: { marginBottom: 10 } }, t('unreadWhy', { site: t(at.hub) }), ' ', h('button', { type: 'button', className: 'em-link', onClick: () => { setFound(null); load(); } }, t('retry'))) : null,
        !found ? (error ? null : h('div', { className: 'em-note', role: 'status' }, t('reading')))
          : files.length === 0 ? h('div', { className: 'em-note' }, t('filesNone'))
            : files.map((f) => h('div', { key: f.path, className: 'em-file', 'data-em-file': f.path }, h('div', null, f.path, h('div', { className: 'em-note' }, `${gb(f.bytes)} · ${says(f)}`), f.rough ? h('div', { className: 'em-err' }, t('rough')) : null),
                here(f) ? h('span', { className: 'em-note' }, t('haveFile')) : usable(f) ? h('button', { type: 'button', className: 'em-btn is-main', disabled: adding !== '', onClick: () => void add(f.path) }, t('addFile', { size: gb(f.bytes) })) : null)),
        found?.more > 0 ? h('div', { className: 'em-note' }, t('filesMore', { n: found.more })) : null);
    }

    /** Searches outlive the page, as the form does. */
    const seek = { hub: '', role: 'lora', family: '', query: '', asked: '', found: null };
    function Community({ t, state, onAt, onAdded }) {
      const [, bump] = useState(0);
      const [error, setError] = useState('');
      const [busy, setBusy] = useState(false);
      const turn = useRef(0);
      seek.hub ||= state.source;
      seek.family ||= (state.models.find((m) => m.ready) ?? state.models.find((m) => m.pick) ?? state.models[0]).family;
      const go = async (change = {}) => {
        Object.assign(seek, change);
        bump((n) => n + 1);
        const mine = ++turn.current;
        const query = seek.query.trim();
        setError('');
        setBusy(true);
        try {
          if (/^(https?:|file:|~?\/)|huggingface\.co|modelscope\./i.test(query)) {
            const { at } = await api('open', { text: query });
            if (mine === turn.current) seek.query = '';
            if (at) onAt(at);
            else onAdded();
          } else {
            const { found } = await api('search', { hub: seek.hub, family: seek.family, role: seek.role, query });
            if (mine === turn.current) Object.assign(seek, { found, asked: query });
          }
        } catch (e) {
          if (mine === turn.current) {
            seek.found = null;
            setError(wrong(t, e));
          }
        }
        if (mine === turn.current) setBusy(false);
      };
      useEffect(() => {
        if (!seek.found) void go();
        return () => void turn.current++;
      }, []);
      const seg = (label, key, options) => h('div', { className: 'em-seg', role: 'group', 'aria-label': label }, options.map((o) => h('button', { key: o.id, type: 'button', 'aria-pressed': seek[key] === o.id, onClick: () => void go({ [key]: o.id }) }, o.label)));
      return h('div', { 'data-em-community': true },
        h('form', { className: 'em-find', onSubmit: (e) => { e.preventDefault(); void go(); } },
          h('input', { value: seek.query, placeholder: t('findHint'), 'aria-label': t('find'), onChange: (e) => { seek.query = e.target.value; bump((n) => n + 1); } }), h('button', { type: 'submit', className: 'em-btn is-main' }, t('find'))),
        h('div', { className: 'em-filters' },
          seg(t('lora'), 'role', [{ id: 'lora', label: t('lora') }, { id: 'model', label: t('whole') }]),
          seg(t('source'), 'hub', ['modelscope', 'huggingface'].map((id) => ({ id, label: t(id) }))),
          h('div', { className: 'em-chips' }, state.families.map((f) => h('button', { key: f.id, type: 'button', 'aria-pressed': f.id === seek.family, onClick: () => void go({ family: f.id }) }, f.name)))),
        h('div', { className: 'em-note' }, t('findNote', { site: t(seek.hub) })),
        error ? h('div', { className: 'em-err', role: 'alert', style: { marginTop: 14 } }, error) : null,
        busy ? h('div', { className: 'em-note', role: 'status', style: { marginTop: 14 } }, t('finding')) : null,
        seek.found && !busy ? (seek.found.length === 0 ? h('div', { className: 'em-empty' }, t('foundNone'))
          : h('div', { className: 'em-shelf' }, seek.found.map((m) => h('button', { key: `${m.hub}/${m.repo}`, type: 'button', className: 'em-found', 'data-em-found': m.repo, title: m.repo, onClick: () => onAt({ hub: m.hub, repo: m.repo, file: '' }) },
              h(Cover, { hub: m.hub, repo: m.repo }), h('div', null, h('b', null, m.title), h('div', { className: 'em-note' }, [t('downloads', { n: count(m.downloads) }), m.license].filter(Boolean).join(' · ')))))) ) : null);
    }

    function Mine({ t, state, act, onAt }) {
      const [text, setText] = useState('');
      const [busy, setBusy] = useState('');
      const [error, setError] = useState('');
      const run = async (path, body) => {
        setBusy(path);
        setError('');
        try {
          const { at } = await api(path, body);
          if (at) onAt(at);
          else setText('');
        } catch (e) {
          setError(wrong(t, e));
        }
        setBusy('');
        void refresh();
      };
      const models = state.models.filter((m) => m.added);
      return h('div', { 'data-em-mine': true },
        models.length + state.loras.length === 0 ? h('div', { className: 'em-note', style: { marginBottom: 18 } }, t('mineNone')) : null,
        models.map((m) => h(ModelCard, { key: m.id, t, model: m, act, family: familyName(state, m.family) })),
        state.loras.map((l) => h(LoraCard, { key: l.id, t, lora: l, state, act })),
        h('div', { className: 'em-sub' }, t('addTitle')),
        h('form', { className: 'em-find', onSubmit: (e) => { e.preventDefault(); if (text.trim() !== '' && !busy) void run('open', { text }); } },
          h('input', { value: text, placeholder: t('addHint'), 'aria-label': t('addHint'), onChange: (e) => setText(e.target.value) }),
          h('button', { type: 'submit', className: 'em-btn is-main', disabled: text.trim() === '' || busy !== '' }, t('addGo')),
          h('button', { type: 'button', className: 'em-btn', disabled: busy !== '', onClick: () => void run('pick', {}) }, t('pickFile'))),
        busy === 'pick' ? h('div', { className: 'em-note', role: 'status' }, t('picking')) : null,
        error ? h('div', { className: 'em-err', role: 'alert' }, error) : null,
        h('div', { className: 'em-note' }, t('addNote', { families: state.families.map((f) => f.name).join(t('listComma')) })));
    }

    /** The LoRAs the chosen model can take: which are on, how strongly, and the words that wake them. */
    function Loras({ t, loras, form, set }) {
      const on = loras.filter((l) => form.loras[l.id] !== undefined);
      const put = (id, weight) => set((f) => ({ loras: Object.fromEntries(Object.entries({ ...f.loras, [id]: weight }).filter(([, w]) => w !== undefined)) }));
      return h('div', { className: 'em-field', role: 'group', 'aria-label': t('lora') }, h('span', null, t('lora')),
        h('div', { className: 'em-chips' }, loras.map((l) => h('button', { key: l.id, type: 'button', title: l.name, 'aria-pressed': form.loras[l.id] !== undefined, onClick: () => put(l.id, form.loras[l.id] === undefined ? 1 : undefined) }, h('span', null, l.name)))),
        on.map((l) => h(React.Fragment, { key: l.id },
          h('label', { className: 'em-lora' }, on.length > 1 ? h('b', { title: l.name }, l.name) : null,
            h('input', { type: 'range', min: 0, max: 2, step: 0.05, value: form.loras[l.id], 'aria-label': t('strength', { name: l.name }), onChange: (e) => put(l.id, Number(e.target.value)) }), h('output', null, form.loras[l.id].toFixed(2))),
          l.trigger && !form.prompt.toLowerCase().includes(l.trigger.toLowerCase())
            ? h('div', null, h('button', { type: 'button', className: 'em-link', onClick: () => set((f) => ({ prompt: [f.prompt.trim(), l.trigger].filter(Boolean).join(', ') })) }, t('addTrigger', { word: l.trigger })))
            : null)));
    }

    function Compose({ t, state, form, set, act, onModels }) {
      const { kind } = form;
      const picker = useRef(null);
      const [over, setOver] = useState(false);
      const [error, setError] = useState('');
      const [open, setOpen] = useState(false);
      const [sending, setSending] = useState(false);
      const all = state.models.filter((m) => m.kind === kind);
      const ready = all.filter((m) => m.ready);
      const model = ready.find((m) => m.id === form.model[kind]) ?? ready.find((m) => m.maxRefs >= form.refs.length) ?? ready[0];
      const kinds = h('div', { className: 'em-seg' }, ['image', 'video'].map((k) => h('button', { key: k, type: 'button', 'aria-pressed': k === kind, onClick: () => { setError(''); set({ kind: k, refs: form.refs.slice(0, k === 'video' ? 1 : 4) }); } }, t(k))));
      if (!model) {
        return h('div', { className: 'em-side' }, kinds, h('div', { className: 'em-note' }, t('needModel')), h('div', null, all.map((m) => h(ModelCard, { key: m.id, t, model: m, act, family: familyName(state, m.family) }))));
      }
      const loras = state.loras.filter((l) => l.ready && l.family === model.family);
      const size = kind === 'video' ? form.videoSize : form.imageSize;
      const area = kind === 'video' ? { small: 640 * 384, standard: 832 * 480, large: 1280 * 704 }[size] : (model.areas ?? { small: 768 * 768, standard: 1024 * 1024 })[size];
      const steps = model.fixedSteps ? model.steps : Number(form.steps) || model.steps;
      const cfg = model.cfg ? Number(form.cfg) || model.cfg : 1;
      const { pace } = model.fit;
      const wait = guess(pace, { area, steps, cfg, refs: form.refs.length, ...(kind === 'video' ? { frames: form.seconds * 24 + 1 } : { count: form.count }) });

      const add = async (files) => {
        setError('');
        for (const file of [...files].slice(0, Math.max(1, model.maxRefs - form.refs.length))) {
          if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setError(t('dropType'));
          try {
            const data = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result);
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(file);
            });
            const { name } = await api('ref', { data });
            set((f) => ({ refs: f.kind === 'video' ? [name] : [...f.refs, name].slice(0, 4) }));
          } catch (e) {
            setError(e.message);
          }
        }
      };
      const go = async () => {
        setError('');
        setSending(true);
        try {
          await api('make', { model: model.id, prompt: form.prompt, refs: form.refs, ratio: form.ratio, size, seed: form.seed, loras: loras.filter((l) => form.loras[l.id] !== undefined).map((l) => ({ id: l.id, weight: form.loras[l.id] })), ...(model.cfg ? { cfg, negative: form.negative } : {}), ...(kind === 'video' ? { seconds: form.seconds } : { count: form.count, steps }) });
        } catch (e) {
          setError(wrong(t, e));
        }
        setSending(false);
        void refresh();
      };
      const can = form.prompt.trim() !== '' && !sending && form.refs.length <= model.maxRefs;
      return h('div', { className: 'em-side' }, kinds,
        h('textarea', { value: form.prompt, 'aria-label': t(kind), placeholder: t(kind === 'video' ? 'promptVideo' : form.refs.length ? 'promptEdit' : 'promptImage'), onChange: (e) => set({ prompt: e.target.value }), onKeyDown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && can) void go(); } }),
        model.maxRefs > 0 || form.refs.length > 0
          ? h('div', { className: 'em-field' }, h('span', null, t(kind === 'video' ? 'refVideo' : 'refsImage')),
              h('div', { className: 'em-refs', onDragOver: (e) => { e.preventDefault(); setOver(true); }, onDragLeave: () => setOver(false), onDrop: (e) => { e.preventDefault(); setOver(false); void add(e.dataTransfer.files); } },
                form.refs.map((name) => h('div', { key: name, className: 'em-ref' }, h('img', { src: `${BASE}/ref/${name}`, alt: '' }), h('button', { type: 'button', 'aria-label': t('removePicture'), onClick: () => set({ refs: form.refs.filter((r) => r !== name) }) }, '×'))),
                form.refs.length < model.maxRefs ? h('button', { type: 'button', className: `em-drop${over ? ' is-over' : ''}`, 'aria-label': t('addPicture'), title: t('addPicture'), onClick: () => picker.current?.click() }, '+') : null,
                h('input', { ref: picker, type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: model.maxRefs > 1, hidden: true, onChange: (e) => { void add(e.target.files).then(() => (picker.current && (picker.current.value = ''))); } })),
              form.refs.length > model.maxRefs ? h('div', { className: 'em-err' }, t('modelNoRefs', { name: model.name })) : null)
          : null,
        h(Chips, { label: t(kind === 'video' && form.refs.length ? 'ratioRef' : 'ratio'), value: form.ratio, onChange: (ratio) => set({ ratio }), options: Object.keys(RATIOS).map((r) => ({ id: r, label: r, icon: shape(r) })) }),
        h(Chips, { label: t('size'), value: size, onChange: (v) => set(kind === 'video' ? { videoSize: v } : { imageSize: v }), options: (kind === 'video' ? ['small', 'standard', 'large'] : ['small', 'standard']).map((s) => ({ id: s, label: t(s) })) }),
        kind === 'video'
          ? h(Chips, { label: t('seconds'), value: form.seconds, onChange: (seconds) => set({ seconds }), options: [1, 2, 3, 4, 5].map((n) => ({ id: n, label: t('sec', { n }) })) })
          : h(Chips, { label: t('count'), value: form.count, onChange: (count) => set({ count }), options: [1, 2, 3, 4].map((n) => ({ id: n, label: String(n) })) }),
        ready.length > 1 ? h(Chips, { label: t('model'), value: model.id, onChange: (id) => set({ model: { ...form.model, [kind]: id }, steps: '', cfg: '' }), options: ready.map((m) => ({ id: m.id, label: h('span', { title: m.name }, m.name) })) }) : null,
        loras.length > 0 ? h(Loras, { t, loras, form, set }) : null,
        open
          ? h(React.Fragment, null,
              h('label', { className: 'em-field' }, h('span', null, t('seed')), h('input', { inputMode: 'numeric', value: form.seed, onChange: (e) => set({ seed: e.target.value.replace(/\D/g, '').slice(0, 10) }) })),
              model.fixedSteps ? null : h('label', { className: 'em-field' }, h('span', null, t('steps')), h('input', { type: 'number', min: 1, max: 50, value: form.steps, placeholder: String(model.steps), onChange: (e) => set({ steps: e.target.value }) })),
              model.cfg ? h('label', { className: 'em-field' }, h('span', null, t('cfg')), h('input', { type: 'number', min: 1, max: 20, step: 0.5, value: form.cfg, placeholder: String(model.cfg), onChange: (e) => set({ cfg: e.target.value }) })) : null,
              model.cfg ? h('label', { className: 'em-field' }, h('span', null, t('negative')), h('textarea', { className: 'is-short', value: form.negative, disabled: cfg <= 1, onChange: (e) => set({ negative: e.target.value }) }), cfg <= 1 ? h('div', { className: 'em-note' }, t('negativeOff')) : null) : null)
          : null,
        h('button', { type: 'button', className: 'em-go', disabled: !can, onClick: go }, wait > 0 ? t('makeAbout', { about: about(t, pace, wait) }) : t('make')),
        error ? h('div', { className: 'em-err', role: 'alert' }, error) : null,
        h('div', { className: 'em-row' }, h('button', { type: 'button', className: 'em-link', onClick: () => setOpen(!open) }, t(open ? 'less' : 'more')), h('button', { type: 'button', className: 'em-link', onClick: onModels }, t('models'))));
    }

    const box = (it) => ({ aspectRatio: `${it.width} / ${it.height}` });
    function Card({ t, item, onOpen, onAgain }) {
      if (isLive(item)) {
        return h('div', { className: 'em-card', style: box(item), 'data-em-item': item.id, title: item.prompt },
          item.previewAt ? h('img', { src: `${BASE}/preview/${item.id}?s=${item.step?.[0] ?? 0}`, alt: '', style: { filter: 'blur(3px)' } }) : null,
          h('div', { className: 'em-live' }, h('span', { role: 'status' }, stageText(t, item)), item.stopping ? null : h('button', { type: 'button', onClick: () => void api('cancel', { id: item.id }).then(refresh) }, t('cancel')), h(Bar, { value: item.fraction ?? 0 })));
      }
      if (item.status !== 'done') {
        return h('div', { className: 'em-card', 'data-em-item': item.id, style: { padding: 14 } },
          h('b', null, t(item.status === 'cancelled' ? 'cancelled' : 'failed')),
          h('div', { className: 'em-note', style: { margin: '4px 0 8px', overflowWrap: 'anywhere' } }, item.prompt.slice(0, 90)),
          item.error ? h('div', { className: 'em-err', style: { marginBottom: 8 } }, item.error.code === 'interrupted' ? t('interrupted') : item.error.message.slice(0, 240)) : null,
          h('div', { className: 'em-row' }, h('button', { type: 'button', className: 'em-link', style: { width: 'auto' }, onClick: () => onAgain(item) }, t('again')), h('button', { type: 'button', className: 'em-link', style: { width: 'auto' }, onClick: () => void api('remove', { id: item.id }).then(refresh) }, t('remove'))));
      }
      const video = item.kind === 'video';
      return h('div', { className: 'em-card', style: box(item), 'data-em-item': item.id },
        h('button', { type: 'button', title: item.prompt, 'aria-label': item.prompt.slice(0, 120), style: { height: '100%' }, onClick: () => onOpen(item.id) },
          video
            ? h('video', { src: fileUrl(item), muted: true, loop: true, playsInline: true, preload: 'metadata', onMouseEnter: (e) => void e.currentTarget.play().catch(() => {}), onMouseLeave: (e) => e.currentTarget.pause() })
            : h('img', { src: fileUrl(item), alt: '', loading: 'lazy' })),
        video ? h('span', { className: 'em-tag' }, t('sec', { n: Math.round(item.frames / item.fps) })) : null);
    }

    function Viewer({ t, item, modelName, canAnimate, canEdit, onClose, onUse }) {
      const panel = useRef(null);
      useEffect(() => {
        const before = document.activeElement;
        panel.current?.focus();
        const key = (e) => e.key === 'Escape' && (e.stopPropagation(), onClose());
        document.addEventListener('keydown', key, true);
        return () => {
          document.removeEventListener('keydown', key, true);
          before?.focus?.();
        };
      }, []);
      const video = item.kind === 'video';
      const button = (key, run) => h('button', { key, type: 'button', className: 'em-btn', onClick: run }, t(key));
      return h('div', { className: 'em-view', role: 'dialog', 'aria-modal': true, 'aria-label': item.prompt.slice(0, 80), tabIndex: -1, ref: panel },
        h('div', { className: 'em-view-stage', onClick: (e) => e.target === e.currentTarget && onClose() },
          video ? h('video', { src: fileUrl(item), controls: true, autoPlay: true, loop: true, muted: true, playsInline: true }) : h('img', { src: fileUrl(item), alt: item.prompt })),
        h('div', { className: 'em-view-info' },
          h('p', null, item.prompt),
          h('div', { className: 'em-note' }, [`${item.width}×${item.height}`, video ? t('sec', { n: (item.frames / item.fps).toFixed(1) }) : null, t('took', { time: timeText(t, (item.doneAt - item.startedAt) / 1000) }), t('seedIs', { n: item.seed })].filter(Boolean).join(' · ')),
          h('div', { className: 'em-note' }, [modelName, ...(item.loras ?? []).map((l) => `${l.name} ${l.weight}`)].filter(Boolean).join(' · ')),
          h('div', { className: 'em-acts' },
            !video && canAnimate ? button('animate', () => onUse(item, 'video')) : null,
            !video && canEdit ? button('edit', () => onUse(item, 'image')) : null,
            button('reuse', () => onUse(item, '')),
            h('a', { className: 'em-btn', href: `${fileUrl(item)}?download`, download: item.file, style: { color: 'inherit', textDecoration: 'none' } }, t('download')),
            button('reveal', () => void api('reveal', { id: item.id })),
            h(SureButton, { className: 'em-btn', label: t('remove'), sure: t('removeSure'), onSure: () => void api('remove', { id: item.id }).then(() => { onClose(); void refresh(); }) }),
            button('close', onClose))));
    }

    const FORM = { kind: 'image', prompt: '', refs: [], ratio: '1:1', imageSize: 'standard', videoSize: 'standard', count: 1, seconds: 2, seed: '', steps: '', cfg: '', negative: '', loras: {}, model: {} };
    /** The form outlives the panel: looking at a conversation and coming back keeps what was typed. */
    let kept = FORM;

    function Panel(props) {
      const t = props.t;
      const { state, failed } = useStudio();
      const [form, setForm] = useState(kept);
      const [page, setPage] = useState('studio');
      const [tab, setTab] = useState('picks');
      /** The repository being looked into. */
      const [at, setAt] = useState(null);
      const [opened, setOpened] = useState('');
      const [notice, setNotice] = useState('');
      const set = (change) => setForm((f) => (kept = { ...f, ...(typeof change === 'function' ? change(f) : change) }));
      const act = (path, body) => {
        setNotice('');
        void api(path, body).catch((e) => setNotice(wrong(t, e))).then(refresh);
      };
      const has = (kind, refs) => state?.models.some((m) => m.kind === kind && m.ready && m.maxRefs >= refs);
      /** Start from something made earlier: as the picture to change or set moving, or its words and settings. */
      const use = async (item, as) => {
        setOpened('');
        const ratio = Object.keys(RATIOS).reduce((best, r) => (Math.abs(Math.log((RATIOS[r][0] / RATIOS[r][1]) * (item.height / item.width))) < Math.abs(Math.log((RATIOS[best][0] / RATIOS[best][1]) * (item.height / item.width))) ? r : best), '1:1');
        if (as === '') return set((f) => ({ kind: item.kind, prompt: item.prompt, refs: item.refs ?? [], ratio, seed: String(item.seed), count: 1, steps: String(item.steps), cfg: item.cfg ? String(item.cfg) : '', negative: item.negative ?? '', loras: Object.fromEntries((item.loras ?? []).map((l) => [l.id, l.weight])), model: { ...f.model, [item.kind]: item.model } }));
        try {
          const { name } = await api('ref', { from: item.id });
          const editor = state.models.find((m) => m.kind === as && m.ready && m.maxRefs > 0);
          set((f) => ({ kind: as, prompt: '', refs: [name], ratio, seed: '', steps: '', cfg: '', model: { ...f.model, [as]: editor?.id } }));
        } catch (e) {
          setNotice(e.message);
        }
      };
      const machine = state?.machine;
      const item = opened && state?.items.find((it) => it.id === opened);
      const head = h('div', { className: 'em-head', 'data-window-drag': true }, h('h1', null, t('title')), About ? h(About, null) : null,
        machine && !machine.reason && page !== 'models' ? h('span', { className: 'em-machine' }, [machine.chip, t('memory', { n: Math.round(machine.memory / 1024 ** 3) }), t('free', { n: Math.round(state.free / 1e9) })].join(' · ')) : h('span', { className: 'em-machine' }),
        state && !machine?.reason ? h('button', { type: 'button', className: 'em-btn', onClick: () => setPage(page === 'models' ? 'studio' : 'models') }, t(page === 'models' ? 'back' : 'models')) : null);
      let body;
      if (!state) body = h('div', { className: 'em-empty' }, failed ? t('offline') : '');
      else if (machine?.reason) body = h('div', { className: 'em-empty' }, h('b', null, t(machine.reason)));
      else if (page === 'models') {
        const picks = state.models.filter((m) => !m.added);
        const mine = state.models.length - picks.length + state.loras.length;
        const tally = (verdict) => picks.filter((m) => m.fit.verdict === verdict).length;
        const added = () => {
          setAt(null);
          setTab('mine');
        };
        const tabs = h('div', { className: 'em-seg em-tabs' }, [['picks', t('tabPicks')], ['community', t('tabCommunity')], ['mine', mine > 0 ? `${t('tabMine')} ${mine}` : t('tabMine')]].map(([id, label]) => h('button', { key: id, type: 'button', 'aria-pressed': id === tab, onClick: () => { setAt(null); setTab(id); } }, label)));
        body = h('div', { className: 'em-page' }, h('div', null, tabs,
          at ? h(Repo, { key: `${at.hub}/${at.repo}`, t, at, state, onBack: () => setAt(null), onAdded: added })
            : tab === 'community' ? h(Community, { t, state, onAt: setAt, onAdded: added })
              : tab === 'mine' ? h(Mine, { t, state, act, onAt: setAt }) : h(React.Fragment, null,
          h('div', { className: 'em-mac', 'data-em-mac': true }, h('b', null, machine.chip),
            h('span', null, [machine.gpuCores ? t('cores', { n: machine.gpuCores }) : null, t('memory', { n: Math.round(machine.memory / 1024 ** 3) }), `macOS ${machine.macOS}`, t('free', { n: Math.round(state.free / 1e9) })].filter(Boolean).join(' · ')),
            h('span', null, ['good', 'slow', 'no'].filter((v) => tally(v) > 0).map((v) => t(`tally_${v}`, { n: tally(v) })).join(t('comma')))),
          picks.map((m) => h(ModelCard, { key: m.id, t, model: m, act })),
          h('div', { className: 'em-row', style: { marginTop: 18 } }, h('span', null, t('source')), h('div', { className: 'em-seg', style: { width: 240 } }, ['modelscope', 'huggingface'].map((s) => h('button', { key: s, type: 'button', 'aria-pressed': s === state.source, onClick: () => act('source', { source: s }) }, t(s))))),
          h('div', { className: 'em-note', style: { marginTop: 8 } }, t('sourceNote')))));
      } else {
        body = h('div', { className: 'em-body' },
          h(Compose, { t, state, form, set, act, onModels: () => setPage('models') }),
          h('div', { className: 'em-main' }, state.items.length === 0
            ? h('div', { className: 'em-empty' }, h('b', null, t('emptyTitle')), state.models.some((m) => m.ready) ? t('empty') : null)
            : h('div', { className: 'em-grid' }, state.items.map((it) => h(Card, { key: it.id, t, item: it, onOpen: setOpened, onAgain: (x) => void use(x, '') })))));
      }
      return h('div', { className: 'em', 'data-em-panel': true }, head,
        notice ? h('div', { className: 'em-err', role: 'alert', style: { padding: '10px 20px 0' } }, notice) : null, body,
        item && item.status === 'done' ? h(Viewer, { key: item.id, t, item, modelName: state.models.find((m) => m.id === item.model)?.name, canAnimate: has('video', 1), canEdit: has('image', 1), onClose: () => setOpened(''), onUse: use }) : null);
    }

    // --- in the conversation ----------------------------------------------------------------------

    function argsOf(block) {
      try {
        const raw = block?.argsRaw ?? block?.call?.argsRaw;
        if (typeof raw === 'string' && raw !== '') return JSON.parse(raw);
      } catch {
        // The call is still streaming in.
      }
      return block?.args && typeof block.args === 'object' ? block.args : {};
    }

    /** The call while it works: what the studio is doing for it, and a way to stop it. */
    function Working({ t, prompt }) {
      const { state } = useStudio();
      const items = (state?.items ?? []).filter((it) => isLive(it) && it.prompt === String(prompt ?? '').trim());
      if (items.length === 0) return null;
      return h('div', { className: 'em', style: { height: 'auto', background: 'none' } }, h('div', { className: 'em-chat' }, items.reverse().map((it) => h('div', { key: it.id, style: { width: 220 } }, h(Card, { t, item: it })))));
    }

    function ToolView(props) {
      const { t, phase, block } = props;
      const settled = phase === 'result';
      const meta = block?.meta ?? {};
      const prompt = argsOf(block).prompt;
      const text = (block?.content ?? []).filter((c) => c?.type === 'text').map((c) => c.text).join('\n');
      return h('div', { style: { fontSize: 'var(--dsh-content-font-size-secondary, 12.5px)', color: C.muted } },
        h('div', null, h('b', null, t('title')), settled && meta.model ? ` · ${meta.model} · ${timeText(t, meta.seconds ?? 0)}` : ''),
        prompt ? h('div', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', marginTop: 4 } }, prompt) : null,
        settled ? (block?.isError ? h('div', { style: { color: C.error, marginTop: 4, whiteSpace: 'pre-wrap' } }, text || t('failed')) : null) : h(Working, { t, prompt }));
    }

    // The tool's card folds away with the turn; what it made is the answer, so it gets a row of its own.
    const RESULT_KIND = 'easy-model-result';
    const ownCalls = new Set();
    const callIdOf = (data) => String(data?.message?.source?.callId ?? data?.message?.toolCallId ?? '');
    const resultDefinition = {
      kind: RESULT_KIND,
      target: 'chat',
      match: (event) => {
        if (event?.type === 'tool/call') {
          if (TOOLS.includes(event.data?.name)) ownCalls.add(String(event.data.callId));
          return null;
        }
        if (event?.type !== 'tool/result' || event.surfaceOp !== 'append' || !ownCalls.has(callIdOf(event.data))) return null;
        return { id: callIdOf(event.data), role: 'start' };
      },
      start: (_context, match) => ({ seq: match.event.seq, isError: match.event.data?.message?.isError === true, meta: match.event.data?.meta ?? {} }),
      update: (context) => context.state,
      buildViewNode: (context) => {
        const { state } = context;
        if (!state || state.isError || !state.meta.items?.length) return null;
        return { key: context.key, kind: RESULT_KIND, id: context.id, target: 'chat', anchorSeq: state.seq + 0.2, location: context.start.location, visibility: 'visible', groupTree: 'turn', data: state };
      },
    };
    function Made({ t, item, video }) {
      const [gone, setGone] = useState(false);
      const common = { src: fileUrl(item), width: item.width, height: item.height, style: { height: 'auto', width: 'auto' }, onError: () => setGone(true) };
      if (gone) return h('div', { style: { color: C.faint } }, t('gone'));
      return video ? h('video', { ...common, controls: true, loop: true, muted: true, playsInline: true, preload: 'metadata' }) : h('img', { ...common, alt: '' });
    }
    function ResultRow(props) {
      const meta = props.node?.data?.meta ?? {};
      return h('div', { className: 'em-chat', 'data-em-result': true }, (meta.items ?? []).map((it) => h(Made, { key: it.id, t: props.t, item: it, video: meta.kind === 'video' })));
    }

    function openPanel(ctx) {
      try {
        ctx.get?.('layout')?.selectPanel?.(PANEL_ID);
      } catch {
        // The sidebar entry still opens it.
      }
    }

    // >>> kadaliao-dsh-updates
    // Update reminders shared by every @kadaliao/dsh-* plugin. The canonical copy is shared/updates.js in
    // kadaliao/dsh-plugins, and `node scripts/sync-updates.mjs` there writes it into each plugin's client.js:
    // edit it there, not here.
    //
    // Each plugin checks only itself: once when it loads, again when its view opens, and when the window comes back to
    // the front after an hour or more, so a page left open for days still hears of a new version. It asks Harness's plugin
    // manager whether a newer version is out (`listVersions`, the same check as its Plugins page). A newer one shows
    // as a bar across the top of the view, which `opens(View)` wraps (the plugin's panel, Prompt EN's vocabulary
    // tab), and as an 「更新」 mark on the plugin's sidebar entry, which `marks(Glyph)` wraps (a dot while the sidebar
    // is folded to its icon rail). Update runs Harness's `updateBundle`: the new version is checked first, and a
    // failed install puts the old one back. Nothing runs on a timer: coming back to the window is what asks again.
    //
    // A plugin that updates itself is removed mid-update, and Harness closes its view with it; its new client half
    // then loads in place. What the update is doing lives on `window.__kadaliaoDshSelfUpdate`, where the copy that
    // comes next finds it, opens the view again (`options.reopen`) and says how it went. Copies of other versions
    // share it, so its shape only grows:
    //   handoff = { phases: { [name]: { step, from, to, requestId, title, icon, reopen, ... } }, listeners: Set<() => void> }
    //
    // `About` is the plugin's version and a link to its repository, for the plugin to put beside its title.
    // `options.version` is the client half's own version (test/updates.test.mjs keeps it equal to package.json);
    // the repository is https://github.com/kadaliao/<package name> unless `options.repo` says otherwise.
    function kadaliaoUpdates(ctx, options) {
      const HANDOFF_KEY = '__kadaliaoDshSelfUpdate';
      const SNOOZE_MS = 24 * 3600e3;
      // A version is offered once it has been public this long: npm can list a version minutes before it serves the tarball.
      const SETTLE_MS = 10 * 60e3;
      // Opening the view again this soon reuses the last answer instead of asking the registry again.
      const REUSE_MS = 60e3;
      // The window coming back to the front asks again once the last question is this old.
      const RECHECK_MS = 3600e3;
      const DONE_HIDE_MS = 15e3;
      const ACTIVE = new Set(['checking', 'removing', 'installing', 'restoring']);
      const React = options.React;
      const h = React.createElement;
      const { useEffect, useState } = React;
      const self = String(options.name);
      const STORE_KEY = `kadaliao-dsh-update:${self}`;
      const VERSION = typeof options.version === 'string' ? options.version : '';
      const REPO = typeof options.repo === 'string' && options.repo !== ''
        ? options.repo
        : `https://github.com/kadaliao/${self.replace(/^@[^/]+\//, '')}`;
      const now = typeof options.now === 'function' ? options.now : () => Date.now();
      const g = typeof window === 'object' && window !== null ? window : globalThis;

      const DICTIONARY = {
        en: {
          title: '{name} {version} is available',
          versions: '{from} → {to}',
          released: 'released {date}',
          update: 'Update',
          retry: 'Try again',
          later: 'Later',
          skip: 'Skip this version',
          close: 'Close',
          details: 'Open in Plugins',
          checking: 'Checking {version}…',
          removing: 'Removing {version}…',
          installing: 'Installing {version}…',
          restoring: 'Putting {version} back…',
          reloads: '{name} closes while it updates and opens again once the new version is in.',
          done: '{name} is updated to {version}.',
          doneRestart: '{name} is updated to {version}. Restart DeepSeek Harness to use it.',
          failed: 'Not updated: {reason}',
          failedRestored: 'Not updated, {version} is back: {reason}',
          failedRemoved: 'Not updated, and {version} could not be put back. Install it again from Plugins.',
          unknown: 'No answer from Harness; check Plugins to see which version is installed.',
          aboutVersion: 'Version {version}',
          aboutSource: 'Source code on GitHub',
          markOffer: 'Update',
          markRunning: 'Updating',
          markFailed: 'Failed',
          markRestart: 'Restart',
        },
        zh: {
          title: '{name} 有新版本 {version}',
          versions: '{from} → {to}',
          released: '{date} 发布',
          update: '更新',
          retry: '再试一次',
          later: '稍后',
          skip: '跳过此版本',
          close: '关闭',
          details: '在插件页查看',
          checking: '正在检查 {version}…',
          removing: '正在移除 {version}…',
          installing: '正在安装 {version}…',
          restoring: '正在装回 {version}…',
          reloads: '更新时{name}会先关闭，装好后自动重新打开。',
          done: '{name} 已更新到 {version}。',
          doneRestart: '{name} 已更新到 {version}，重启 DeepSeek Harness 后生效。',
          failed: '没有更新：{reason}',
          failedRestored: '没有更新，已装回 {version}：{reason}',
          failedRemoved: '没有更新，{version} 也没能装回。请到「插件」里重新安装。',
          unknown: 'Harness 没有回音，请到「插件」里看看装的是哪个版本。',
          aboutVersion: '版本 {version}',
          aboutSource: '在 GitHub 上查看源码',
          markOffer: '更新',
          markRunning: '更新中',
          markFailed: '更新失败',
          markRestart: '待重启',
        },
      };

      // The words stay out of the plugin's own dictionary: Harness's locale picks between two strings, which says the language.
      function language() {
        try {
          if (typeof ctx.locale?.resolveText === 'function') {
            const lang = ctx.locale.resolveText({ en: 'en', zh: 'zh' });
            if (lang === 'zh' || lang === 'en') return lang;
          }
        } catch {
          // The page's language below.
        }
        const lang = String(g.document?.documentElement?.lang || g.navigator?.language || 'en').toLowerCase();
        return lang.startsWith('zh') ? 'zh' : 'en';
      }

      function say(key, params) {
        const template = DICTIONARY[language()][key] ?? DICTIONARY.en[key] ?? key;
        return params ? template.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? '')) : template;
      }

      // --- what this copy knows, and what outlives it ---------------------------------------------

      /** This copy's own view of the plugin: the Remote it may use, the last offer, and whether the view is open. */
      const local = { remote: null, offer: null, checking: false, checkedAt: 0, askedAt: 0, viewing: 0 };
      const renders = new Set();

      const handoff = (() => {
        let current = g[HANDOFF_KEY];
        if (current === null || typeof current !== 'object' || current.phases === null || typeof current.phases !== 'object') {
          current = { phases: {}, listeners: new Set() };
          try {
            g[HANDOFF_KEY] = current;
          } catch {
            // A frozen global keeps the update to this copy.
          }
        }
        if (!(current.listeners instanceof Set)) current.listeners = new Set();
        return current;
      })();

      function notify() {
        for (const render of [...renders]) {
          try {
            render();
          } catch {
            // One view failing leaves the others.
          }
        }
      }

      /** Every copy alive redraws: an update a removed copy started ends in the copy that replaced it. */
      function emit() {
        for (const listener of [...handoff.listeners]) {
          try {
            listener();
          } catch {
            // As above.
          }
        }
        if (!handoff.listeners.has(notify)) notify();
      }

      function phaseOf() {
        const phase = handoff.phases[self];
        return phase !== null && typeof phase === 'object' ? phase : undefined;
      }

      function setPhase(phase) {
        if (phase === undefined) delete handoff.phases[self];
        else handoff.phases[self] = phase;
        emit();
      }

      // --- what this browser remembers -------------------------------------------------------------

      function emptyStore() {
        return { v: 1, snoozed: null, snoozedUntil: 0, skipped: null };
      }

      function readStore() {
        try {
          const raw = g.localStorage?.getItem(STORE_KEY);
          const value = raw ? JSON.parse(raw) : null;
          if (value !== null && typeof value === 'object' && value.v === 1) return { ...emptyStore(), ...value };
        } catch {
          // A private window or a blocked store remembers nothing.
        }
        return emptyStore();
      }

      function writeStore(change) {
        const next = { ...readStore(), ...change, v: 1 };
        try {
          g.localStorage?.setItem(STORE_KEY, JSON.stringify(next));
        } catch {
          // As above.
        }
        return next;
      }

      // --- reading Harness's answers ---------------------------------------------------------------

      function messageOf(error) {
        if (error instanceof Error) return error.message;
        return typeof error === 'string' ? error : 'unknown error';
      }

      /** A Remote answer `{ ok, value }` or `{ ok: false, error }`; a bare value passes through. */
      function unwrap(answer) {
        if (answer !== null && typeof answer === 'object' && typeof answer.ok === 'boolean') {
          return answer.ok ? { ok: true, value: answer.value } : { ok: false, message: answer.error?.message ?? 'refused' };
        }
        return { ok: true, value: answer };
      }

      async function call(remote, method, ...args) {
        try {
          const fn = remote?.pluginManager?.[method];
          if (typeof fn !== 'function') return { ok: false, message: `pluginManager.${method} is missing` };
          return unwrap(await fn.apply(remote.pluginManager, args));
        } catch (error) {
          return { ok: false, message: messageOf(error) };
        }
      }

      function installable(version) {
        return version !== null && typeof version === 'object' && typeof version.version === 'string'
          && version.bundle === true && version.incompatible === undefined && version.deprecated === undefined && version.prerelease !== true;
      }

      function settled(version, at) {
        const published = typeof version.publishedAt === 'string' ? Date.parse(version.publishedAt) : NaN;
        return !Number.isFinite(published) || published + SETTLE_MS <= at;
      }

      /** The newest version worth offering from a listing (newest first, all newer than the installed one). */
      function choose(list, at) {
        if (list === null || typeof list !== 'object' || list.status !== 'listed' || !Array.isArray(list.versions)) return undefined;
        return list.versions.find((version) => installable(version) && settled(version, at));
      }

      /** This plugin as Harness lists it: null when the list could not be read, undefined when it is not there. */
      async function mine(remote) {
        // Harness's client refuses a call with the wrong number of arguments: `listBundles` takes one since 0.3.0-rc.4
        // (which bundles to list) and took none before.
        let answer = await call(remote, 'listBundles', {});
        if (!answer.ok) answer = await call(remote, 'listBundles');
        if (!answer.ok || !Array.isArray(answer.value)) return null;
        return answer.value.find((bundle) => bundle !== null && typeof bundle === 'object' && bundle.name === self && bundle.installed !== false);
      }

      /** What is installed settles an update whose answer was lost, and retires an offer another surface applied. */
      function settleWith(bundle) {
        const version = typeof bundle?.version === 'string' ? bundle.version : undefined;
        const phase = phaseOf();
        if (phase !== undefined && (ACTIVE.has(phase.step) || phase.step === 'unknown') && version === phase.to) setPhase({ ...phase, step: 'done' });
        if (local.offer !== null && local.offer.installed !== version) {
          local.offer = null;
          local.checkedAt = 0;
        }
      }

      async function check(remote) {
        if (local.checking) return;
        local.checking = true;
        local.askedAt = now();
        try {
          const bundle = await mine(remote);
          // An unreadable list is asked again the next time the view opens.
          if (bundle === null) return;
          settleWith(bundle);
          // Only a copy installed from a registry and switched on is offered updates; a folder or Git install is not.
          if (bundle === undefined || bundle.update !== 'registry' || bundle.enabled === false || typeof bundle.version !== 'string') {
            local.offer = null;
            local.checkedAt = now();
            return;
          }
          const answer = await call(remote, 'listVersions', self, {});
          if (!answer.ok || answer.value?.status !== 'listed') return;
          const chosen = choose(answer.value, now());
          local.offer = chosen === undefined
            ? null
            : {
              name: self,
              title: bundle.meta?.title ?? null,
              icon: typeof bundle.meta?.icon === 'string' ? bundle.meta.icon : null,
              installed: typeof answer.value.installed === 'string' ? answer.value.installed : bundle.version,
              version: chosen.version,
              publishedAt: typeof chosen.publishedAt === 'string' ? chosen.publishedAt : null,
              registry: answer.value.registry === undefined ? null : answer.value.registry,
            };
          local.checkedAt = now();
        } finally {
          local.checking = false;
          emit();
        }
      }

      /** Ask unless an answer from the last minute stands. */
      function lookNow() {
        if (local.remote === null || local.checking || now() - local.checkedAt < REUSE_MS) return;
        void check(local.remote).catch(() => {});
      }

      /** Ask again when the view is open and the last answer is older than a minute. */
      function maybeCheck() {
        if (local.viewing > 0) lookNow();
      }

      /** The window is in front again: ask when the last question, answered or not, is an hour old. */
      function returned() {
        if (g.document?.hidden === true) return;
        if (now() - Math.max(local.checkedAt, local.askedAt) < RECHECK_MS) return;
        lookNow();
      }

      /** Listen for the window coming back: focus, or the tab shown again. */
      function listenForReturn() {
        const doc = g.document;
        const offs = [];
        for (const target of [g, doc]) {
          if (typeof target?.addEventListener !== 'function') continue;
          const event = target === doc ? 'visibilitychange' : 'focus';
          target.addEventListener(event, returned);
          offs.push(() => target.removeEventListener?.(event, returned));
        }
        return () => {
          for (const off of offs.splice(0)) off();
        };
      }

      async function revalidate(remote) {
        const bundle = await mine(remote);
        if (bundle === null) return;
        settleWith(bundle);
        emit();
        maybeCheck();
      }

      /** The view opened: check, and return what closing it does. */
      function opened() {
        local.viewing += 1;
        maybeCheck();
        let open = true;
        return () => {
          if (!open) return;
          open = false;
          local.viewing = Math.max(0, local.viewing - 1);
        };
      }

      function uuid() {
        try {
          if (typeof g.crypto?.randomUUID === 'function') return g.crypto.randomUUID();
        } catch {
          // An insecure context has no randomUUID.
        }
        const bytes = new Uint8Array(16);
        try {
          g.crypto.getRandomValues(bytes);
        } catch {
          for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
        }
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      }

      function isApplied(result) {
        const application = result?.application;
        return application === 'applied' || application === 'overridden' || application === 'restart-required';
      }

      /** How an update ended, as the bar says it. */
      function outcomeOf(answer, from) {
        if (!answer.ok) return { step: 'unknown', reason: answer.message };
        const value = answer.value ?? {};
        const result = value.result ?? {};
        if (isApplied(result)) return { step: 'done', restart: result.application === 'restart-required' };
        const reason = String(result.error?.diagnostic || result.error?.code || result.application || 'failed').trim();
        if (value.restore === undefined) return { step: 'failed', reason, kept: true };
        if (isApplied(value.restore)) return { step: 'failed', reason, restored: true, from };
        return { step: 'failed', reason, removed: true, from };
      }

      async function update() {
        const remote = local.remote;
        const offer = local.offer;
        const phase = phaseOf();
        if (remote === null || offer === null || (phase !== undefined && (ACTIVE.has(phase.step) || phase.step === 'done'))) return;
        const requestId = uuid();
        // Harness closes the view when it removes this version; the copy that comes next opens it again.
        setPhase({ step: 'checking', from: offer.installed, to: offer.version, requestId, title: offer.title, icon: offer.icon, reopen: local.viewing > 0 });
        const answer = await call(remote, 'updateBundle', self, offer.version, { registry: offer.registry, requestId });
        const outcome = outcomeOf(answer, offer.installed);
        const current = phaseOf();
        // Closed meanwhile, or a lost answer arriving after what is installed already said it worked.
        if (current?.requestId !== requestId || (outcome.step === 'unknown' && current.step === 'done')) return;
        setPhase({ ...current, ...outcome });
        if (outcome.step === 'done' && local.offer?.version === offer.version) local.offer = null;
        // A lost answer is settled by what is installed now.
        if (outcome.step === 'unknown' && local.remote !== null) await revalidate(local.remote);
      }

      function progress(event) {
        const phase = phaseOf();
        if (event === null || typeof event !== 'object' || typeof event.step !== 'string' || phase === undefined) return;
        if (phase.requestId === event.requestId && ACTIVE.has(phase.step)) setPhase({ ...phase, step: event.step });
      }

      /** What the bar shows, if anything. */
      function shown() {
        const phase = phaseOf();
        if (phase !== undefined) return { phase, offer: local.offer };
        const offer = local.offer;
        if (offer === null) return null;
        const store = readStore();
        if (store.skipped === offer.version) return null;
        if (store.snoozed === offer.version && now() < store.snoozedUntil) return null;
        return { phase: undefined, offer };
      }

      /** Forget how the last update ended; one still running stays. */
      function close() {
        const phase = phaseOf();
        if (phase === undefined || ACTIVE.has(phase.step)) return;
        if (phase.step === 'done' && local.offer?.version === phase.to) local.offer = null;
        setPhase(undefined);
      }

      function later() {
        const view = shown();
        if (view === null || (view.phase !== undefined && ACTIVE.has(view.phase.step))) return;
        close();
        if (view.offer !== null) writeStore({ snoozed: view.offer.version, snoozedUntil: now() + SNOOZE_MS });
        emit();
      }

      function skip() {
        const view = shown();
        if (view === null || view.offer === null || (view.phase !== undefined && ACTIVE.has(view.phase.step))) return;
        close();
        writeStore({ skipped: view.offer.version });
        emit();
      }

      // --- the bar ---------------------------------------------------------------------------------

      const C = {
        tint: 'color-mix(in srgb, var(--dsw-alias-brand-primary, #4d6bfe) 8%, var(--dsw-alias-bg-layer-1, #fff))',
        border: 'var(--dsw-alias-border-l1, rgba(0,0,0,.08))',
        primary: 'var(--dsw-alias-label-primary, #1f2329)',
        muted: 'var(--dsw-alias-label-secondary, #646a73)',
        faint: 'var(--dsw-alias-label-tertiary, #8f959e)',
        brand: 'var(--dsw-alias-brand-primary, #4d6bfe)',
        onBrand: 'var(--dsw-alias-label-primary-foreground, #fff)',
        ok: 'var(--dsw-alias-state-success-primary, #2ea121)',
        error: 'var(--dsw-alias-state-error-primary, #d83931)',
      };

      function titleOf(title) {
        if (title !== null && title !== undefined) {
          try {
            if (typeof ctx.locale?.resolveText === 'function') {
              const text = ctx.locale.resolveText(title);
              if (typeof text === 'string' && text !== '') return text;
            }
          } catch {
            // The fallback below.
          }
          if (typeof title === 'string') return title;
          if (typeof title === 'object') return title[language()] ?? title.en ?? self;
        }
        return self.replace(/^@kadaliao\/dsh-/, '');
      }

      function day(iso) {
        const at = typeof iso === 'string' ? new Date(iso) : null;
        if (at === null || Number.isNaN(at.getTime())) return null;
        const pad = (n) => String(n).padStart(2, '0');
        return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
      }

      /** The line of a pnpm log that says what went wrong, else its last line, kept short; the whole log goes in the tooltip. */
      function headline(text) {
        const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        const line = lines.find((l) => /\bERR_[A-Z0-9_]+|\bERR!|\berror\b/i.test(l)) ?? lines.at(-1) ?? '';
        return line.length > 160 ? `${line.slice(0, 157)}…` : line;
      }

      function Btn({ kind, onClick, children, label }) {
        const primary = kind === 'update';
        return h(
          'button',
          {
            type: 'button',
            onClick,
            'aria-label': label,
            title: label,
            'data-kadaliao-update-action': kind,
            style: {
              font: 'inherit',
              fontSize: 12,
              lineHeight: '18px',
              padding: primary ? '3px 10px' : '3px 6px',
              borderRadius: 6,
              border: 0,
              background: primary ? C.brand : 'transparent',
              color: primary ? C.onBrand : C.muted,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            },
          },
          children,
        );
      }

      /** The bar's two lines: what it is about, and the detail under it. */
      function lines(view, name) {
        const { phase, offer } = view;
        const to = phase?.to ?? offer?.version;
        const date = offer === null ? null : day(offer.publishedAt);
        const meta = offer === null ? null : [say('versions', { from: offer.installed, to: offer.version }), date === null ? null : say('released', { date })].filter(Boolean).join(' · ');
        if (phase === undefined) return { head: say('title', { name, version: to }), detail: meta, tone: 'muted' };
        if (ACTIVE.has(phase.step)) {
          const version = phase.step === 'restoring' || phase.step === 'removing' ? phase.from : phase.to;
          return { head: say(phase.step, { version }), detail: say('reloads', { name }), tone: 'muted' };
        }
        if (phase.step === 'done') return { head: say(phase.restart ? 'doneRestart' : 'done', { name, version: phase.to }), detail: null, tone: 'ok' };
        const head = say('title', { name, version: to });
        if (phase.step === 'unknown') return { head, detail: say('unknown'), tone: 'error', full: phase.reason };
        if (phase.removed) return { head, detail: say('failedRemoved', { version: phase.from }), tone: 'error', full: phase.reason };
        if (phase.restored) return { head, detail: say('failedRestored', { version: phase.from, reason: headline(phase.reason) }), tone: 'error', full: phase.reason };
        return { head, detail: say('failed', { reason: headline(phase.reason) }), tone: 'error', full: phase.reason };
      }

      /** Draws the component again whenever what the bar or the mark shows may have changed. */
      function useRedraw() {
        const [, setTick] = useState(0);
        useEffect(() => {
          const render = () => setTick((n) => n + 1);
          renders.add(render);
          return () => {
            renders.delete(render);
          };
        }, []);
      }

      function Bar() {
        useRedraw();
        const view = shown();
        const done = view?.phase?.step === 'done';
        useEffect(() => {
          if (!done) return undefined;
          const timer = setTimeout(close, DONE_HIDE_MS);
          return () => clearTimeout(timer);
        }, [done]);
        if (view === null) return null;
        const { phase, offer } = view;
        const name = titleOf(phase?.title ?? offer?.title);
        const icon = phase?.icon ?? offer?.icon ?? null;
        const busy = phase !== undefined && ACTIVE.has(phase.step);
        const text = lines(view, name);
        const navigation = (() => {
          try {
            const face = ctx.get?.('pluginNavigation');
            return typeof face?.openBundle === 'function' ? face : null;
          } catch {
            return null;
          }
        })();
        const canUpdate = offer !== null && (phase === undefined || phase.step === 'failed' || phase.step === 'unknown');
        const buttons = busy
          ? []
          : done
            ? [h(Btn, { key: 'close', kind: 'close', onClick: close, label: say('close') }, '×')]
            : [
              canUpdate ? h(Btn, { key: 'update', kind: 'update', onClick: () => void update(), label: say(phase === undefined ? 'update' : 'retry') }, say(phase === undefined ? 'update' : 'retry')) : null,
              h(Btn, { key: 'later', kind: 'later', onClick: later, label: say('later') }, say('later')),
              offer !== null ? h(Btn, { key: 'skip', kind: 'skip', onClick: skip, label: say('skip') }, say('skip')) : null,
            ].filter(Boolean);
        return h(
          'div',
          {
            role: 'status',
            'aria-live': 'polite',
            'data-kadaliao-update': phase?.step ?? 'offer',
            // The top row of the view while it shows: Harness on macOS has no title bar and moves the window by such
            // rows, less the buttons in them. Does nothing in a browser or on Windows.
            'data-window-drag': true,
            style: {
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '6px 10px',
              padding: '8px 12px',
              background: C.tint,
              borderBottom: `1px solid ${C.border}`,
              color: C.primary,
              fontSize: 13,
              lineHeight: '18px',
              flexShrink: 0,
              boxSizing: 'border-box',
            },
          },
          icon ? h('img', { src: icon, alt: '', width: 20, height: 20, style: { width: 20, height: 20, borderRadius: 5, flexShrink: 0, objectFit: 'cover' } }) : null,
          h(
            'div',
            { style: { flex: '1 1 180px', minWidth: 0 } },
            h(
              navigation ? 'button' : 'div',
              navigation
                ? {
                  type: 'button',
                  title: say('details'),
                  onClick: () => navigation.openBundle(self),
                  style: { font: 'inherit', fontWeight: 600, color: text.tone === 'ok' ? C.ok : C.primary, background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left' },
                }
                : { style: { fontWeight: 600, color: text.tone === 'ok' ? C.ok : C.primary } },
              text.head,
            ),
            text.detail === null
              ? null
              : h(
                'div',
                {
                  'data-kadaliao-update-detail': '',
                  title: text.full ?? undefined,
                  style: { fontSize: 12, marginTop: 1, color: text.tone === 'error' ? C.error : C.muted, overflowWrap: 'anywhere' },
                },
                text.detail,
              ),
          ),
          buttons.length === 0 ? null : h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, marginLeft: 'auto' } }, buttons),
        );
      }

      const FRAME = { display: 'flex', flexDirection: 'column', height: '100%', width: '100%', minHeight: 0, minWidth: 0 };
      const BODY = { flex: '1 1 0%', minHeight: 0, minWidth: 0, position: 'relative' };

      /** The plugin's own view, with the bar above it; opening it is what checks. The frame never changes shape, so the view is not remounted when the bar comes and goes. */
      function opens(View) {
        if (View === null || View === undefined) return View;
        return function KadaliaoUpdateFrame(props) {
          useEffect(() => opened(), []);
          return h('div', { 'data-kadaliao-update-frame': self, style: FRAME }, h(Bar, null), h('div', { style: BODY }, h(View, props)));
        };
      }

      // --- the sidebar mark -----------------------------------------------------------------------------

      /** What the plugin's sidebar entry says: an offer the bar would show, an update running or failed, or a restart owed. */
      function markOf() {
        const view = shown();
        if (view === null) return null;
        const { phase } = view;
        if (phase === undefined) return 'offer';
        if (ACTIVE.has(phase.step)) return 'running';
        if (phase.step === 'failed' || phase.step === 'unknown') return 'failed';
        return phase.step === 'done' && phase.restart ? 'restart' : null;
      }

      const MARK_WORD = { offer: 'markOffer', running: 'markRunning', failed: 'markFailed', restart: 'markRestart' };
      const MARK_INK = 'var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary, #4d6bfe))';
      // The pill sits at the right end of the row it is drawn in; a row is a button, which this makes its containing
      // block. A sidebar row whose pin shows on hover moves the pill out of the pin's way.
      const MARK_CSS = '\n'
        + 'button:has([data-kadaliao-update-pill]){position:relative}\n'
        + 'div:hover:has(> button + button) > button [data-kadaliao-update-pill],'
        + 'div:has(> button + button):has(:focus-visible) > button [data-kadaliao-update-pill]{right:36px!important}\n';

      function injectMarkStyle() {
        const doc = g.document;
        if (typeof doc?.createElement !== 'function' || doc.head === null || doc.head === undefined) return () => {};
        const style = doc.createElement('style');
        style.setAttribute('data-kadaliao-update-style', self);
        style.textContent = MARK_CSS;
        doc.head.appendChild(style);
        return () => style.remove();
      }

      /**
       * The plugin's sidebar glyph with the update mark beside it: a pill at the end of its row (「更新」, 「更新中」,
       * 「更新失败」, 「待重启」) at the sidebar's 16px, a dot on the glyph on the folded rail's larger size. `options.pill`
       * true or false fixes which; `options.style` adjusts the pill.
       */
      function marks(Glyph, markOptions) {
        if (Glyph === null || Glyph === undefined) return Glyph;
        const fixed = typeof markOptions?.pill === 'boolean' ? markOptions.pill : null;
        const extra = markOptions?.style ?? null;
        return function KadaliaoUpdateMark(props) {
          useRedraw();
          const glyph = h(Glyph, props);
          const mark = markOf();
          if (mark === null) return glyph;
          const error = mark === 'failed';
          const ink = error ? C.error : MARK_INK;
          const pill = fixed ?? !(typeof props?.size === 'number' && props.size > 16);
          if (pill) {
            return h(
              'span',
              { 'data-kadaliao-update-mark': mark, style: { display: 'contents' } },
              glyph,
              h(
                'span',
                {
                  'data-kadaliao-update-pill': self,
                  style: {
                    position: 'absolute',
                    top: '50%',
                    right: 8,
                    transform: 'translateY(-50%)',
                    padding: '0 7px',
                    borderRadius: 9,
                    background: `color-mix(in srgb, ${ink} 12%, transparent)`,
                    color: ink,
                    fontSize: 11,
                    fontWeight: 400,
                    lineHeight: '18px',
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none',
                    transition: 'right .12s ease',
                    ...extra,
                  },
                },
                say(MARK_WORD[mark]),
              ),
            );
          }
          return h(
            'span',
            { 'data-kadaliao-update-mark': mark, style: { position: 'relative', display: 'inline-flex' } },
            glyph,
            h('span', {
              'data-kadaliao-update-dot': self,
              title: say(MARK_WORD[mark]),
              style: { position: 'absolute', top: -2, right: -3, width: 7, height: 7, borderRadius: '50%', background: ink, pointerEvents: 'none' },
            }),
          );
        };
      }

      // --- version and repository -------------------------------------------------------------------

      // GitHub's mark (Octicons mark-github), drawn in the text colour.
      const GITHUB_MARK = 'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z';

      /** The plugin's version and a GitHub mark linking to its repository, small and muted; `style` overrides the colour or spacing. */
      function About(props) {
        const style = props?.style ?? null;
        const size = typeof props?.size === 'number' ? props.size : 14;
        return h(
          'span',
          {
            'data-kadaliao-about': self,
            style: { display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, fontSize: 12, lineHeight: '16px', fontWeight: 400, color: C.faint, whiteSpace: 'nowrap', ...style },
          },
          VERSION === ''
            ? null
            : h('span', { 'data-kadaliao-version': VERSION, title: say('aboutVersion', { version: VERSION }), style: { fontVariantNumeric: 'tabular-nums', userSelect: 'text' } }, `v${VERSION}`),
          h(
            'a',
            {
              href: REPO,
              target: '_blank',
              rel: 'noopener noreferrer',
              title: say('aboutSource'),
              'aria-label': say('aboutSource'),
              'data-kadaliao-repo': REPO,
              onClick: (event) => event?.stopPropagation?.(),
              style: { display: 'inline-flex', alignItems: 'center', color: 'inherit', padding: 2, margin: -2, borderRadius: 4, textDecoration: 'none' },
            },
            h('svg', { viewBox: '0 0 16 16', width: size, height: size, fill: 'currentColor', 'aria-hidden': 'true', style: { display: 'block' } }, h('path', { d: GITHUB_MARK })),
          ),
        );
      }

      // --- joining ---------------------------------------------------------------------------------

      const api = { opens, marks, markOf, opened, returned, check, update, later, skip, close, shown, readStore, choose, outcomeOf, headline, local, handoff, About, version: VERSION, repo: REPO };
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => injectMarkStyle(), `${self}: update mark style`);
        ctx.effect(() => listenForReturn(), `${self}: update check on return`);
        ctx.effect(() => {
          handoff.listeners.add(notify);
          return () => {
            handoff.listeners.delete(notify);
          };
        }, `${self}: update handoff`);
      } else {
        handoff.listeners.add(notify);
      }
      if (typeof ctx.inject !== 'function') return api;
      const join = (scope) => {
        const remote = scope.remote;
        if (remote === null || typeof remote !== 'object' || typeof remote.pluginManager?.listBundles !== 'function') return undefined;
        const offs = [];
        const listen = (event, fn) => {
          try {
            const off = remote.$on?.(event, fn);
            if (typeof off === 'function') offs.push(off);
          } catch {
            // A Remote without events still checks when the view opens.
          }
        };
        local.remote = remote;
        listen('plugin-manager/changed', () => void revalidate(remote).catch(() => {}));
        listen('plugin-manager/update-state', progress);
        // A copy that replaced one mid-update opens the view Harness closed and reads how it went. Any other copy checks
        // once now, so the sidebar entry can say 「更新」 before the view is ever opened.
        const phase = phaseOf();
        if (phase !== undefined) {
          if (phase.reopen === true) {
            setPhase({ ...phase, reopen: false });
            // After apply(ctx) has registered the view, which may still be running when this joins.
            void Promise.resolve()
              .then(() => {
                if (typeof options.reopen === 'function') options.reopen();
              })
              .catch(() => {
                // The view stays closed; the bar shows the next time it opens.
              });
          }
          void revalidate(remote).catch(() => {});
        } else {
          lookNow();
        }
        emit();
        return () => {
          for (const off of offs.splice(0)) {
            try {
              off();
            } catch {
              // Already gone.
            }
          }
          if (local.remote === remote) local.remote = null;
          emit();
        };
      };
      ctx.inject(['remote', 'remote.pluginManager', 'remoteAccess'], (scope) => {
        const access = scope.remoteAccess;
        if (access !== null && typeof access === 'object' && typeof access.whenAccess === 'function') {
          // Only a Peer that may update plugins is told about updates; the owner always may.
          return access.whenAccess('pluginManager/updateBundle', () => join(scope) ?? (() => {}));
        }
        return join(scope);
      });
      return api;
    }
    // <<< kadaliao-dsh-updates

    return {
      inject: ['slots', 'locale', 'uiConversation'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, DICTIONARY), 'easy-model: dictionaries');
        ctx.effect(() => {
          const style = document.createElement('style');
          style.textContent = CSS;
          document.head.append(style);
          return () => style.remove();
        }, 'easy-model: style');
        const updates = kadaliaoUpdates(ctx, { React, name: '@kadaliao/dsh-easy-model', version: VERSION, reopen: () => openPanel(ctx) });
        About = updates.About;
        let bound = null;
        const tr = (key, params) => {
          try {
            bound ??= ctx.locale.bind?.(NS) ?? null;
            if (typeof bound === 'function') return bound(key, params);
          } catch {
            // The English below.
          }
          return fallbackT(key, params);
        };
        const withT = (Component) => (props) => h(Component, { ...props, t: typeof props.t === 'function' ? props.t : tr });
        for (const key of TOOLS) ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({ name: 'tool.call.toolview', key, locale: NS }, withT(ToolView)));
        ctx.uiConversation.events.register(resultDefinition);
        ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({ name: 'conversation.chat.node', key: RESULT_KIND, locale: NS }, withT(ResultRow)));
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 31, label: () => tr('title') }, updates.marks(Glyph)));
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS }, updates.opens(withT(Panel))));
      },
    };
  },
});
