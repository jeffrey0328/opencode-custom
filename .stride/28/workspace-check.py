from pathlib import Path
from shutil import which
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).parent
with sync_playwright() as p:
    edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
    b = p.chromium.launch(executable_path=str(edge) if edge.exists() else which("chromium"))
    page = b.new_page(viewport={"width": 1500, "height": 1000})
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto((root / "desktop.html").as_uri())
    page.click("[data-view=next]")

    def click(k):
        page.locator(f'[data-do="{k}"]:visible').first.click(timeout=3500)

    def side_sheet(name):
        return page.locator(".sideTabBar .sheet").filter(has_text=name)

    def chat():
        if page.locator(".overlay").count():
            click("overlayBack")

    # 1 打开右侧工作区 -> 右侧标签栏先建「新页面」标签，选择列表在标签内；顶部没有标签行
    click("tools")
    expect(page.locator(".side .workspaceChooser")).to_be_visible()
    expect(side_sheet("新页面")).to_have_count(1)
    expect(page.locator(".pageTabs")).to_have_count(0)
    for sel in [".side .website", ".side .reader", ".side .console"]:
        expect(page.locator(sel)).to_have_count(0)
    print("1 右侧标签栏先建标签+无顶部标签行：通过")

    # 2 右侧标签内选网页 -> 原标签变网页，不新增标签
    page.locator('.side [data-do="pick:web"]').click()
    expect(page.locator(".side .website")).to_be_visible()
    expect(side_sheet("网页")).to_have_count(1)
    expect(side_sheet("新页面")).to_have_count(0)
    print("2 右侧标签内选工具原标签改名：通过")

    # 3 收起面板保留右侧标签；再开保留网页标签并新增一个选择标签
    click("closePanel")
    expect(page.locator(".side")).to_have_count(0)
    click("tools")
    expect(side_sheet("网页")).to_have_count(1)
    expect(side_sheet("新页面")).to_have_count(1)
    expect(page.locator(".side .workspaceChooser")).to_be_visible()
    print("3 收起保留标签/重开先选：通过")

    # 4 右侧加号再建标签，选文件后两标签可切换；文件页左列表右内容
    click("sideAdd")
    expect(side_sheet("新页面")).to_have_count(2)
    page.locator('.side [data-do="pick:files"]').click()
    expect(side_sheet("文件")).to_have_count(1)
    geo = page.evaluate("""() => {
      const t=document.querySelector('.side .tree').getBoundingClientRect();
      const d=document.querySelector('.side .document').getBoundingClientRect();
      return t.right<=d.left+1 && t.width>60 && d.width>80;
    }""")
    assert geo, "右侧文件页应左列表右内容"
    side_sheet("网页").locator("button").first.click()
    expect(page.locator(".side .website")).to_be_visible()
    side_sheet("文件").locator("button").first.click()
    expect(page.locator(".side .reader")).to_be_visible()
    print("4 右侧多标签切换+文件左右分栏：通过")

    # 5 右侧标签整页打开 -> 整页覆盖主区域与右侧工作区，左侧栏保留；返回恢复原布局
    page.locator('.side [data-do^="detachSide:"]').click()
    expect(page.locator(".overlay")).to_be_visible()
    expect(page.locator("aside")).to_be_visible()
    expect(page.locator(".side")).to_have_count(0)
    expect(page.locator(".overlayBody .reader")).to_be_visible()
    expect(side_sheet("网页")).to_have_count(0)
    click("overlayBack")
    expect(page.locator(".overlay")).to_have_count(0)
    expect(page.locator("aside")).to_be_visible()
    expect(side_sheet("网页")).to_have_count(1)
    expect(page.locator(".side .website")).to_be_visible()
    print("5 整页覆盖保留侧边栏/返回恢复：通过")

    # 5b 整页覆盖期间点左侧对话、新对话、首页都关闭覆盖层
    def detach_to_overlay():
        if not page.locator(".side").count():
            click("tools")
        if page.locator(".side .workspaceChooser").count():
            page.locator('.side [data-do="pick:web"]').click()
        page.locator('.side [data-do^="detachSide:"]').click()
        expect(page.locator(".overlay")).to_be_visible()

    detach_to_overlay()
    page.locator("aside .history .row").first.click()
    expect(page.locator(".overlay")).to_have_count(0)
    expect(page.locator(".bubble").first).to_be_visible()
    for nav in ["new", "home"]:
        detach_to_overlay()
        click(nav)
        expect(page.locator(".overlay")).to_have_count(0)
    print("5b 左侧对话/新对话/首页关闭整页覆盖：通过")

    # 6 拓展菜单整页打开；Esc 返回；再开并「在右侧并排显示」回右侧标签
    click("tools")
    page.locator('.side [data-do="pick:web"]').click()
    click("extSidebarToggle")
    click("open:palette")
    expect(page.locator(".overlay")).to_be_visible()
    expect(page.locator("aside")).to_be_visible()
    expect(page.locator(".side")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(page.locator(".overlay")).to_have_count(0)
    click("extSidebarToggle")
    click("open:palette")
    click("overlayDock")
    expect(page.locator(".overlay")).to_have_count(0)
    expect(page.locator(".side .swatches")).to_be_visible()
    expect(side_sheet("项目色板")).to_have_count(1)
    click("closePanel")
    print("6 拓展整页/Esc 返回/并排回右侧：通过")

    # 7 拓展默认收起，右侧原位下拉；左侧拓展在按钮右侧弹菜单，再点/Esc/点外部都关闭
    click("tools")
    expect(page.locator(".side .chooser .extChild")).to_have_count(0)
    page.locator('.side [data-do="extToggle"]').click()
    expect(page.locator(".side .chooser .extChild").first).to_be_visible()
    page.locator('.side [data-do="extToggle"]').click()
    expect(page.locator(".side .chooser .extChild")).to_have_count(0)
    menu = page.locator(".extMenu")
    click("extSidebarToggle")
    expect(menu).to_be_visible()
    expect(menu.locator('[data-do="open:palette"]')).to_be_visible()
    expect(page.locator("aside .extList")).to_have_count(0)
    click("extSidebarToggle")
    expect(menu).to_have_count(0)
    click("extSidebarToggle")
    expect(menu).to_be_visible()
    page.keyboard.press("Escape")
    expect(menu).to_have_count(0)
    click("extSidebarToggle")
    expect(menu).to_be_visible()
    page.locator("#caption").click()
    expect(menu).to_have_count(0)
    print("7 拓展收起+右侧下拉+左侧按钮菜单：通过")

    # 8 Esc 关闭右侧临时标签；叉关掉最后一个标签后面板收起、焦点回入口
    page.keyboard.press("Escape")
    expect(side_sheet("新页面")).to_have_count(0)
    expect(page.locator(".side")).to_have_count(1)
    side_sheet("项目色板").locator('[data-do^="sideDrop:"]').click()
    expect(page.locator(".side")).to_have_count(1)
    side_sheet("网页").locator('[data-do^="sideDrop:"]').click()
    expect(page.locator(".side")).to_have_count(0)
    expect(page.locator(".titlebar [data-do=tools]")).to_be_focused()
    print("8 Esc 取消临时标签/关尽收起并回焦点：通过")

    # 9 网页地址可输入回车 + 两操作只留图标
    click("tools")
    page.locator('.side [data-do="pick:web"]').click()
    addr = page.locator(".address input[name=address]")
    expect(addr).to_be_visible()
    addr.fill("https://blackbean.example/updates")
    addr.press("Enter")
    expect(page.locator(".website")).to_contain_text("更新记录")
    for label in ["选元素", "加入对话"]:
        btn = page.locator(f'.webActions [aria-label="{label}"]')
        expect(btn).to_be_visible()
        assert btn.inner_text().strip() == ""
    print("9 网页地址可输入/纯图标：通过")

    # 10 右侧宽度收窄、标签溢出时，当前标签自动滚进可见区
    page.locator('[data-edge="right"]').press("Home")
    for _ in range(3):
        click("sideAdd")
        ok = page.evaluate("""() => {
          const list=document.querySelector('.sideTabBar .pageTabList');
          const act=list.querySelector('.sheet.active');
          const l=list.getBoundingClientRect(), a=act.getBoundingClientRect();
          return a.left>=l.left-1 && a.right<=l.right+1;
        }""")
        assert ok, "当前右侧标签被裁掉"
    page.dblclick('[data-edge="right"]')
    print("10 溢出自动滚到当前标签：通过")

    # 11 模型选择器里添加提供商：示例登录+连接名称，完成后回到选择器接着选；取消也回选择器
    click("closePanel")
    click("model")
    expect(page.locator('.modelPicker [data-do="pickerAddProvider"]')).to_be_visible()
    click("pickerAddProvider")
    click("preset:0")
    expect(page.locator("#providerConnection")).to_be_visible()
    click("mockLogin")
    expect(page.locator(".providerDetail")).to_contain_text("示例登录已完成")
    page.locator("#customProvider [type=submit]").click()
    expect(page.locator(".modelPicker")).to_be_visible()
    expect(page.locator(".modelResults")).to_contain_text("Google")
    click("pickerAddProvider")
    click("close")
    expect(page.locator(".modelPicker")).to_be_visible()
    click("pickProvider:2")
    page.locator(".modelRow .modelName").first.click()
    expect(page.locator(".compose [data-do=model]")).to_contain_text("Gemini")
    print("11 选择器内添加提供商/完成与取消都回选择器：通过")

    # 12 连接改名在设置页内联编辑（不弹模态）；移除提供商有确认且只移这条连接
    click("more")
    click("settings")
    click("section:providers")
    click("provider:2")
    click("renameConnection:2")
    expect(page.locator(".settingsDialog")).to_be_visible()
    expect(page.locator(".modal")).to_have_count(1)
    expect(page.locator("#renameValue")).to_be_visible()
    page.fill("#renameValue", "临时名字")
    page.locator('[data-do^="cancelConnection"]:visible').first.click()
    expect(page.locator("#renameValue")).to_have_count(0)
    expect(page.locator(".providerDetail")).to_contain_text("默认")
    click("renameConnection:2")
    page.fill("#renameValue", "工作订阅")
    click("saveConnection:2")
    expect(page.locator(".providerDetail")).to_contain_text("工作订阅")
    click("removeProvider:2")
    expect(page.locator(".modal")).to_contain_text("移除Google · 工作订阅？")
    click("confirmRemoveProvider:2")
    expect(page.locator(".settingsScroll")).not_to_contain_text("Google")
    expect(page.locator(".settingsScroll")).to_contain_text("Anthropic")
    click("close")
    print("12 连接改名内联编辑/确认移除单条连接：通过")

    # 13 自定义：单名字、协议默认、模型行、获取模型、密钥；没有「添加连接」
    click("more")
    click("settings")
    click("section:providers")
    click("addProvider")
    click("addProvider:custom")
    expect(page.locator("#providerConnection")).to_have_count(0)
    expect(page.locator('[data-do^="authMethod"]')).to_have_count(0)
    expect(page.locator("#providerProtocol")).to_have_value("OpenAI Chat Completions")
    page.select_option("#providerProtocol", "OpenAI Responses")
    expect(page.locator(".modelConfigRow")).to_have_count(1)
    expect(page.locator('[data-do="fetchModels"]')).to_be_disabled()
    page.fill("#providerName", "示例服务")
    page.fill("#providerURL", "https://demo.example/v1")
    page.fill("#providerKey", "demo-1234")
    expect(page.locator('[data-do="fetchModels"]')).to_be_enabled()
    first = page.locator(".modelConfigRow").first
    first.locator('[data-field="id"]').fill("studio:lite")
    first.locator('[data-field="name"]').fill("Studio Lite")
    click("fetchModels")
    expect(page.locator('.fetchRow', has_text='studio:lite').locator('input')).to_be_disabled()
    page.locator(".fetchRow", has_text="studio-pro").locator("input").check()
    click("applyFetch")
    expect(page.locator(".modelConfigRow")).to_have_count(2)
    expect(page.locator(".modelConfigRow").nth(1).locator('[data-field="name"]')).to_have_value("Studio Pro")
    pro = page.locator(".modelConfigRow").nth(1)
    pro.locator('.levelPicker input[value="最大"]').check()
    pro.locator('[data-field="context"]').fill("256000")
    pro.locator(".levelPicker label", has_text="低").locator("input").uncheck()
    page.locator('[data-do="addModelRow"]').click()
    expect(page.locator(".modelConfigRow")).to_have_count(3)
    page.locator(".modelConfigRow").nth(2).locator('[data-do^="dropModelRow"]').click()
    expect(page.locator(".modelConfigRow")).to_have_count(2)
    expect(page.locator(".modelConfigRow").nth(1).locator('.levelPicker input[value="低"]')).not_to_be_checked()
    page.locator(".modelConfigRow").nth(1).locator('[data-field="id"]').fill("studio:lite")
    expect(page.locator("#providerKey")).to_have_value("demo-1234")
    page.locator("#customProvider [type=submit]").click()
    expect(page.locator(".modelConfigRow.invalid")).to_have_count(1)
    expect(page.locator(".modelConfigRow").nth(1)).to_contain_text("模型 ID 重复")
    page.locator(".modelConfigRow").nth(1).locator('[data-field="id"]').fill("studio-pro")
    page.locator("#customProvider [type=submit]").click()
    expect(page.locator(".providerDetail")).to_contain_text("studio:lite")
    expect(page.locator(".providerDetail")).to_contain_text("Studio Lite")
    expect(page.locator(".providerDetail")).to_contain_text("studio-pro")
    expect(page.locator(".providerDetail")).to_contain_text("上下文 256000")
    expect(page.locator(".providerDetail")).to_contain_text("OpenAI Responses")
    expect(page.locator(".providerDetail")).to_contain_text("····1234")
    expect(page.locator('[data-do^="addConnection"]')).to_have_count(0)
    click("close")
    print("13 自定义单名字/协议/模型行/获取模型/密钥：通过")

    click('model')
    click('pickProvider:2')
    page.locator('.modelRow', has_text='Studio Lite').hover()
    expect(page.locator('.effortMenu [role=menuitemradio]')).to_have_text(['低','中','高'])
    page.locator('.modelRow', has_text='Studio Pro').hover()
    expect(page.locator('.effortMenu [role=menuitemradio]')).to_have_text(['中','高','超高','最大'])
    page.get_by_role('menuitemradio',name='最大',exact=True).click()
    expect(page.locator('.compose [data-do=model] small')).to_have_text('最大')
    print('14 按模型区分超高与最大，选择后输入框显示最大：通过')

    # 附加：设置下拉选择不再被工作区选择拦截
    click("more")
    click("settings")
    click("section:general")
    picker = page.get_by_role("button", name="后续消息行为")
    picker.click()
    page.get_by_role("option", name="加入队列").click()
    expect(picker).to_have_text("加入队列")
    print("附加 设置下拉选择正常：通过")

    assert not errs, errs
    b.close()
    print("全部通过：右侧标签栏；整页覆盖保留侧边栏与返回；左侧导航关闭覆盖；拓展按钮菜单与并排；溢出滚动；选择器内添加提供商；连接改名内联与移除。")
