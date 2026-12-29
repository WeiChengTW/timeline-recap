"""產生 iPhone 捷徑：收到「開始日、結束日」（可選第 3 行分段樣式），批次讀出那段時間照片的 Metadata Dictionary（含原始時區與 GPS），
零迴圈、零 CLGeocoder，放進剪貼簿後打開網站。
簽過才裝得起來。在登入 iCloud 的 Mac 上：
python3 shortcut.py && shortcuts sign --mode anyone --input TravelRecap.wflow --output TravelRecap.shortcut"""
import plistlib, uuid

SITE = 'https://weichengtw.github.io/timeline-recap/#paste'
uid = lambda n: str(uuid.uuid5(uuid.NAMESPACE_URL, SITE + n)).upper()
out = lambda n, label: {'Type': 'ActionOutput', 'OutputUUID': uid(n), 'OutputName': label}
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

# 零迴圈分批讀取 Metadata Dictionary（每批上限 400 張，避免大相簿在 iOS 爆記憶體 OOM）：
# - 查 Metadata Dictionary 走本機 EXIF（不觸發 CLGeocoder，不受 50 次/分鐘限速）
# - 0 個 Repeat with Each 迴圈，避開捷徑迴圈開銷與記憶體累積
# - 第 2 行輸出 `#batch <張數> <最後一張日期>`，由網站自動合併並續讀下一批
# - 保留原始拍攝時區（OffsetTimeOriginal）與選填車速（Speed），交給網站 photo.js 解析
actions = [
    act('text.split', 'days', text=ref({'Type': 'ExtensionInput'}), WFTextSeparator='New Lines'),
    act('getitemfromlist', 'a', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='First Item'),
    act('detect.date', 'from', WFInput=ref(out('a', 'Item from List'))),
    act('getitemfromlist', 'b', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='Item At Index', WFItemIndex=2),
    act('detect.date', 'to', WFInput=ref(out('b', 'Item from List'))),
    act('filter.photos', 'pics', WFContentItemSortProperty='Date Taken', WFContentItemSortOrder='Oldest First',
        WFContentItemLimitEnabled=True, WFContentItemLimitNumber=400,
        WFContentItemFilter={
            'WFSerializationType': 'WFContentPredicateTableTemplate',
            'Value': {'WFActionParameterFilterPrefix': 1, 'WFContentPredicateBoundedDate': False, 'WFActionParameterFilterTemplates': [
                row('Date Taken', 1003, {'Date': ref(out('from', 'Dates')), 'AnotherDate': ref(out('to', 'Dates'))}),
                row('Is a Screenshot', 4, {'Bool': False, 'Unit': 4}),
                row('Media Type', 4, {'Enumeration': {'Value': 'Image', 'WFSerializationType': 'WFStringSubstitutableState'}}),
                row('File Extension', 5, {'String': 'png', 'Unit': 4})]}}),
    act('count', 'n', WFCountType='Items', WFInput=ref(out('pics', 'Photos')), Input=ref(out('pics', 'Photos'))),
    when('any', 0, 100, out('pics', 'Photos')),
    act('getitemfromlist', 'lastPic', WFInput=ref(out('pics', 'Photos')), WFItemSpecifier='Last Item'),
    act('properties.images', 'lastDt', WFInput=ref(out('lastPic', 'Item from List')), WFContentItemPropertyName='Date Taken'),
    act('format.date', 'lastDay', WFDate=text(out('lastDt', 'Date Taken')), WFDateFormatStyle='Custom', WFDateFormat='yyyy-MM-dd'),
    act('notification', WFNotificationActionTitle='旅行回顧', WFNotificationActionBody=text('本批找到 ', out('n', 'Count'), ' 張照片，正在批次讀取時間和位置。')),
    act('properties.images', 'metas', WFInput=ref(out('pics', 'Photos')), WFContentItemPropertyName='Metadata Dictionary'),
    act('gettext', 'metatxt', WFTextActionText=text(out('metas', 'Metadata Dictionary'))),
    act('text.replace', 'gps_only', WFInput=text(out('metatxt', 'Text')), WFReplaceTextFind=r'(?m)^(?![^\r\n]*"\{GPS\}")[^\r\n]*\r?\n?', WFReplaceTextReplace='', WFReplaceTextRegularExpression=True, WFReplaceTextCaseSensitive=False),
    act('gettext', 'all', WFTextActionText=text('timeline-recap\n#batch ', out('n', 'Count'), ' ', out('lastDay', 'Formatted Date'), '\n', out('gps_only', 'Updated Text'))),
    act('setclipboard', WFInput=ref(out('all', 'Text')), WFLocalOnly=True),  # 不經過 iCloud 同步到其他裝置
    when('any', 1),
    act('gettext', 'empty', WFTextActionText='timeline-recap\n#batch 0\n'),
    act('setclipboard', WFInput=ref(out('empty', 'Text')), WFLocalOnly=True),
    when('any', 2),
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
