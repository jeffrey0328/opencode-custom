// 颜色（主色、背景色、高亮色、提醒色）、字体、字号都在原型的设置页里设置，并记在浏览器里。
function frame(ctx, open, state) {
  var q = "scheme=" + ctx.scheme + "&state=" + (state || "data") + (open ? "&open=" + open : "");
  return '<iframe src="app.html?' + q + '" style="border:0;width:100%;height:100%;display:block" title="手机端原型"></iframe>';
}

function page(id, label, open) {
  return {
    id: id,
    label: label,
    render: function (ctx) { return frame(ctx, open, "data"); },
    states: {
      empty: function (ctx) { return frame(ctx, open, "empty"); },
      loading: function (ctx) { return frame(ctx, open, "loading"); },
      error: function (ctx) { return frame(ctx, open, "error"); }
    }
  };
}

var pages = [
  page("main", "对话列表", ""),
  page("menu", "设备下拉", "menu"),
  page("new", "新建对话", "new"),
  page("project", "选择项目", "project"),
  page("model", "选择模型", "model"),
  page("chatmodel", "对话中换模型", "chatmodel"),
  page("chat", "对话", "chat"),
  page("voice", "语音输入", "voice"),
  page("settings", "设置", "settings"),
  page("device", "设备设置", "device"),
  page("colors", "颜色设置", "colors"),
  page("add", "添加设备", "add")
];

var schemes = [
  { id: "light", label: "浅色", vars: { "--bg": "#f4edd8" } },
  { id: "dark", label: "深色", vars: { "--bg": "#15140f" } }
];

var layouts = [{ id: "list", label: "对话列表为主页" }];

window.PROTOTYPE = {
  product: "opencode 手机端",
  ends: {
    android: {
      ready: true,
      techNote: "承载形态未定：候选是继续做同一个网页应用的手机布局，或单独的手机 App。此原型是网页，只用来定界面；待决策任务拍板后再选技术。数据均为模拟，语音识别与纠正是脚本演示。云端图标暂时禁用。字体定为 Inter + 思源黑体（均为 SIL OFL 1.1 开源许可，可免费商用），从 jsDelivr 加载，断网时回退系统字体。设备图标只在对话列表页显示；待批准的授权与提问卡片放在输入框上方。",
      devices: [
        { id: "a412", label: "412 × 915", w: 412, h: 915 },
        { id: "a360", label: "360 × 780", w: 360, h: 780 }
      ],
      schemes: schemes,
      layouts: layouts,
      versions: [{ id: "v4", label: "版本四" }],
      pages: pages
    },
    ios: {
      ready: true,
      techNote: "同安卓：此原型只定界面，不决定技术。",
      devices: [{ id: "i390", label: "390 × 844", w: 390, h: 844 }],
      schemes: schemes,
      layouts: layouts,
      versions: [{ id: "v4", label: "版本四" }],
      pages: pages
    }
  }
};

