"""產生 iPhone 捷徑：收到「開始日\n結束日」，讀出那段時間照片的時間和位置，放進剪貼簿後打開網站。
簽過才裝得起來。在登入 iCloud 的 Mac 上：
python3 shortcut.py && shortcuts sign --mode anyone --input TimelineRecap.wflow --output TimelineRecap.shortcut"""
import plistlib, uuid

SITE = 'https://weichengtw.github.io/timeline-recap/#paste'
uid = lambda n: str(uuid.uuid5(uuid.NAMESPACE_URL, SITE + n)).upper()
out = lambda n, label: {'Type': 'ActionOutput', 'OutputUUID': uid(n), 'OutputName': label}
item = {'Type': 'Variable', 'VariableName': 'Repeat Item'}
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

actions = [
    act('text.split', 'days', text=ref({'Type': 'ExtensionInput'}), WFTextSeparator='New Lines'),
    act('getitemfromlist', 'a', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='First Item'),
    act('detect.date', 'from', WFInput=ref(out('a', 'Item from List'))),
    act('getitemfromlist', 'b', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='Last Item'),
    act('detect.date', 'to', WFInput=ref(out('b', 'Item from List'))),
    act('filter.photos', 'pics', WFContentItemSortProperty='Date Taken', WFContentItemSortOrder='Oldest First', WFContentItemFilter={
        'WFSerializationType': 'WFContentPredicateTableTemplate',
        'Value': {'WFActionParameterFilterPrefix': 1, 'WFContentPredicateBoundedDate': False, 'WFActionParameterFilterTemplates': [
            row('Date Taken', 1003, {'Date': ref(out('from', 'Dates')), 'AnotherDate': ref(out('to', 'Dates'))}),
            row('Is a Screenshot', 4, {'Bool': False, 'Unit': 4})]}}),
    act('count', 'n', WFCountType='Items', WFInput=ref(out('pics', 'Photos')), Input=ref(out('pics', 'Photos'))),
    act('notification', WFNotificationActionTitle='旅行回顧', WFNotificationActionBody=text('找到 ', out('n', 'Count'), ' 張照片，正在讀取時間和位置。讀完會自動打開網站。')),
    act('repeat.each', GroupingIdentifier=uid('loop'), WFControlFlowMode=0, WFInput=ref(out('pics', 'Photos'))),
    act('properties.images', 'taken', WFInput=ref(item), WFContentItemPropertyName='Date Taken'),
    act('format.date', 'iso', WFDate=text(out('taken', 'Date Taken')), WFDateFormatStyle='ISO 8601', WFISO8601IncludeTime=True),
    act('properties.images', 'place', WFInput=ref(item), WFContentItemPropertyName='Location'),
    act('properties.locations', 'lat', WFInput=ref(out('place', 'Location')), WFContentItemPropertyName='Latitude'),
    act('properties.locations', 'lng', WFInput=ref(out('place', 'Location')), WFContentItemPropertyName='Longitude'),
    act('gettext', 'line', WFTextActionText=text(out('iso', 'Formatted Date'), ' ', out('lat', 'Latitude'), ' ', out('lng', 'Longitude'))),
    act('repeat.each', 'lines', GroupingIdentifier=uid('loop'), WFControlFlowMode=2),
    act('gettext', 'all', WFTextActionText=text('timeline-recap\n', out('lines', 'Repeat Results'))),
    act('setclipboard', WFInput=ref(out('all', 'Text')), WFLocalOnly=True),  # 不經過 iCloud 同步到其他裝置
    act('url', 'site', WFURLActionURL=SITE),
    act('openurl', WFInput=ref(out('site', 'URL'))),
]
plistlib.dump({
    'WFWorkflowActions': actions, 'WFWorkflowName': 'TimelineRecap',
    'WFWorkflowClientVersion': '2700.0.4', 'WFWorkflowMinimumClientVersion': 900, 'WFWorkflowMinimumClientVersionString': '900',
    'WFWorkflowIcon': {'WFWorkflowIconGlyphNumber': 61440, 'WFWorkflowIconStartColor': 4251333119},
    'WFWorkflowImportQuestions': [], 'WFWorkflowTypes': [], 'WFWorkflowOutputContentItemClasses': [],
    'WFWorkflowInputContentItemClasses': ['WFStringContentItem'], 'WFWorkflowHasShortcutInputVariables': True,
    'WFWorkflowNoInputBehavior': {'Name': 'WFWorkflowNoInputBehaviorShowError', 'Parameters': {'Error': '請從旅行回顧網站按「從 iPhone 相簿讀取」。'}},
}, open('TimelineRecap.wflow', 'wb'), fmt=plistlib.FMT_BINARY)
