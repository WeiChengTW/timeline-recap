"""產生 iPhone 捷徑：收到「每段抽樣上限」與多行「開始日|結束日」（半開區間），
分段隨機抽樣讀出照片的 Metadata Dictionary（含原始時區與 GPS），
不觸發 CLGeocoder、整年最多約 1,260 張、一次跑完不爆記憶體，放進剪貼簿後打開網站。
簽過才裝得起來。在登入 iCloud 的 Mac 上：
python3 shortcut.py && shortcuts sign --mode anyone --input TravelRecap.wflow --output TravelRecap.shortcut"""
import plistlib, uuid

SITE = 'https://weichengtw.github.io/timeline-recap/#paste'
GPS_ONLY_RE = r'(?m)^(?![^\r\n]*"\{GPS\}")[^\r\n]*\r?\n?'
uid = lambda n: str(uuid.uuid5(uuid.NAMESPACE_URL, SITE + n)).upper()
out = lambda n, label: {'Type': 'ActionOutput', 'OutputUUID': uid(n), 'OutputName': label}
var = lambda name: {'Type': 'Variable', 'VariableName': name}
ref = lambda v: {'Value': v, 'WFSerializationType': 'WFTextTokenAttachment'}
def text(*parts):  # 文字裡夾變數：變數的位置放 U+FFFC
    s, at = '', {}
    for p in parts:
        if isinstance(p, dict): at[f'{{{len(s)}, 1}}'] = p; s += '\ufffc'
        else: s += p
    return {'Value': {'string': s, 'attachmentsByRange': at}, 'WFSerializationType': 'WFTextTokenString'}
def act(name, key=None, **p):
    if key: p['UUID'] = uid(key)
    return {'WFWorkflowActionIdentifier': 'is.workflow.actions.' + name, 'WFWorkflowActionParameters': p}
row = lambda prop, op, values: {'Property': prop, 'Operator': op, 'Values': values, 'Removable': True}
def when(group, mode, code=None, v=None, **p):  # 如果 0、否則 1、結束 2
    if code: p.update(WFCondition=code, WFInput={'Type': 'Variable', 'Variable': ref(v)})
    return act('conditional', GroupingIdentifier=uid(group), WFControlFlowMode=mode, **p)

# 分段隨機抽樣讀取 Metadata Dictionary（預設每 10 天隨機抽最多 35 張，整年 36 段最多約 1,260 張）：
# - 查 Metadata Dictionary 走本機 EXIF（不觸發 CLGeocoder，不受 50 次/分鐘限速）
# - 0 個單張照片 Repeat 迴圈，只在網站切好的時間段（約 1–36 段）上迴圈
# - 峰值記憶體壓在 ~400 MB（BackgroundShortcutRunner）與 ~540 MB（ShortcutsUI），一次完成免來回
# - 保留原始拍攝時區（OffsetTimeOriginal）與選填車速（Speed），交給網站 photo.js 解析
actions = [
    act('text.split', 'lines', text=ref({'Type': 'ExtensionInput'}), WFTextSeparator='New Lines'),
    act('getitemfromlist', 'limRaw', WFInput=ref(out('lines', 'Split Text')), WFItemSpecifier='First Item'),
    act('detect.number', 'lim', WFInput=ref(out('limRaw', 'Item from List'))),
    act('notification', WFNotificationActionTitle='旅行回顧', WFNotificationActionBody='正在分段抽樣讀取照片的時間和位置，請稍候並保持螢幕亮著。'),
    act('repeat.each', GroupingIdentifier=uid('loop'), WFControlFlowMode=0, WFInput=ref(out('lines', 'Split Text'))),
    when('isPair', 0, 99, var('Repeat Item'), WFConditionalActionString='|'),
    act('text.split', 'pair', text=ref(var('Repeat Item')), WFTextSeparator='Custom', WFTextCustomSeparator='|'),
    act('getitemfromlist', 'mA', WFInput=ref(out('pair', 'Split Text')), WFItemSpecifier='First Item'),
    act('detect.date', 'mFrom', WFInput=ref(out('mA', 'Item from List'))),
    act('getitemfromlist', 'mB', WFInput=ref(out('pair', 'Split Text')), WFItemSpecifier='Last Item'),
    act('detect.date', 'mTo', WFInput=ref(out('mB', 'Item from List'))),
    act('filter.photos', 'pics',
        WFContentItemSortProperty='Random',
        WFContentItemLimitEnabled=True,
        WFContentItemLimitNumber=ref(out('lim', 'Numbers')),
        WFContentItemFilter={
            'WFSerializationType': 'WFContentPredicateTableTemplate',
            'Value': {'WFActionParameterFilterPrefix': 1, 'WFContentPredicateBoundedDate': False, 'WFActionParameterFilterTemplates': [
                row('Date Taken', 1003, {'Date': ref(out('mFrom', 'Dates')), 'AnotherDate': ref(out('mTo', 'Dates'))}),
                row('Is a Screenshot', 4, {'Bool': False, 'Unit': 4}),
                row('Media Type', 4, {'Enumeration': {'Value': 'Image', 'WFSerializationType': 'WFStringSubstitutableState'}}),
                row('File Extension', 5, {'String': 'png', 'Unit': 4})]}}),
    when('hasPics', 0, 100, out('pics', 'Photos')),
    act('properties.images', 'metas', WFInput=ref(out('pics', 'Photos')), WFContentItemPropertyName='Metadata Dictionary'),
    act('gettext', 'metatxt', WFTextActionText=text(out('metas', 'Metadata Dictionary'))),
    act('text.replace', 'gps_only', WFInput=text(out('metatxt', 'Text')), WFReplaceTextFind=GPS_ONLY_RE, WFReplaceTextReplace='', WFReplaceTextRegularExpression=True, WFReplaceTextCaseSensitive=False),
    act('appendvariable', WFVariableName='Chunks', WFInput=ref(out('gps_only', 'Updated Text'))),
    when('hasPics', 2),
    when('isPair', 2),
    act('repeat.each', GroupingIdentifier=uid('loop'), WFControlFlowMode=2),
    when('hasChunks', 0, 100, var('Chunks')),
    act('text.combine', 'joined', text=ref(var('Chunks')), WFTextSeparator='New Lines'),
    act('gettext', 'all', WFTextActionText=text('timeline-recap\n', out('joined', 'Combined Text'))),
    act('setclipboard', WFInput=ref(out('all', 'Text')), WFLocalOnly=True),  # 不經過 iCloud 同步到其他裝置
    when('hasChunks', 1),
    act('gettext', 'empty', WFTextActionText='timeline-recap\n'),
    act('setclipboard', WFInput=ref(out('empty', 'Text')), WFLocalOnly=True),
    when('hasChunks', 2),
    act('url', 'site', WFURLActionURL=SITE),
    act('openurl', WFInput=ref(out('site', 'URL'))),
]
plistlib.dump({
    'WFWorkflowActions': actions, 'WFWorkflowName': 'TravelRecap',
    'WFWorkflowClientVersion': '2700.0.4', 'WFWorkflowMinimumClientVersion': 900, 'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowIcon': {'WFWorkflowIconGlyphNumber': 61440, 'WFWorkflowIconStartColor': 4251333119},
    'WFWorkflowImportQuestions': [], 'WFWorkflowTypes': [], 'WFWorkflowOutputContentItemClasses': [],
    'WFWorkflowInputContentItemClasses': ['WFStringContentItem'], 'WFWorkflowHasShortcutInputVariables': True,
    'WFWorkflowNoInputBehavior': {'Name': 'WFWorkflowNoInputBehaviorShowError', 'Parameters': {'Error': '請從旅行回顧網站按「從 iPhone 相簿讀取」。'}},
}, open('TravelRecap.wflow', 'wb'), fmt=plistlib.FMT_BINARY)
