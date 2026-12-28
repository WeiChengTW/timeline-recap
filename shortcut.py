"""產生 iPhone 捷徑：收到「開始日、結束日、分段樣式」三行，讀出那段時間照片的時間和位置，放進剪貼簿後打開網站。
簽過才裝得起來。在登入 iCloud 的 Mac 上：
python3 shortcut.py && shortcuts sign --mode anyone --input TravelRecap.wflow --output TravelRecap.shortcut"""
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

prop = lambda v, name, **more: {**v, 'Aggrandizements': [{'Type': 'WFPropertyVariableAggrandizement', 'PropertyName': name}]
       + ([{'Type': 'WFDateFormatVariableAggrandizement', 'WFDateFormatStyle': 'ISO 8601', 'WFISO8601IncludeTime': True}] if more else [])}
var = lambda name: {'Type': 'Variable', 'VariableName': name}
def when(group, mode, code=None, v=None, **p):  # 如果 0、否則 1、結束 2
    if code: p.update(WFCondition=code, WFInput={'Type': 'Variable', 'Variable': ref(v)})
    return act('conditional', GroupingIdentifier=uid(group), WFControlFlowMode=mode, **p)

# 查位置很慢（實測每張約 0.3 秒），查日期幾乎不花時間：同一小時只查到第一張有位置的為止，行程準確度不變
actions = [
    act('text.split', 'days', text=ref({'Type': 'ExtensionInput'}), WFTextSeparator='New Lines'),
    act('getitemfromlist', 'a', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='First Item'),
    act('detect.date', 'from', WFInput=ref(out('a', 'Item from List'))),
    act('getitemfromlist', 'b', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='Item At Index', WFItemIndex=2),
    act('detect.date', 'to', WFInput=ref(out('b', 'Item from List'))),
    act('getitemfromlist', 'span', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='Last Item'),  # 取時間前幾個字當一段，由網站決定，例如 ^.{13} 是一小時
    act('filter.photos', 'pics', WFContentItemSortProperty='Date Taken', WFContentItemSortOrder='Oldest First', WFContentItemFilter={
        'WFSerializationType': 'WFContentPredicateTableTemplate',
        'Value': {'WFActionParameterFilterPrefix': 1, 'WFContentPredicateBoundedDate': False, 'WFActionParameterFilterTemplates': [
            row('Date Taken', 1003, {'Date': ref(out('from', 'Dates')), 'AnotherDate': ref(out('to', 'Dates'))}),
            row('Is a Screenshot', 4, {'Bool': False, 'Unit': 4})]}}),
    act('count', 'n', WFCountType='Items', WFInput=ref(out('pics', 'Photos')), Input=ref(out('pics', 'Photos'))),
    act('notification', WFNotificationActionTitle='旅行回顧', WFNotificationActionBody=text('找到 ', out('n', 'Count'), ' 張照片，開始讀取。照片多要幾分鐘，請不要關掉「捷徑」。')),
    act('gettext', 'none', WFTextActionText='-'),
    act('setvariable', WFVariableName='Last', WFInput=ref(out('none', 'Text'))),
    act('setvariable', WFVariableName='Month', WFInput=ref(out('none', 'Text'))),
    act('repeat.each', GroupingIdentifier=uid('loop'), WFControlFlowMode=0, WFInput=ref(out('pics', 'Photos'))),
    act('gettext', 'iso', WFTextActionText=text(prop(item, 'Date Taken', iso=1))),
    when('same', 0, 8, out('iso', 'Text'), WFConditionalActionString=text(var('Last'))),  # 開頭一樣：這一小時已經有了
    when('same', 1),
    act('properties.images', 'place', WFInput=ref(item), WFContentItemPropertyName='Location'),
    act('properties.locations', 'lat', WFInput=ref(out('place', 'Location')), WFContentItemPropertyName='Latitude'),
    when('has', 0, 100, out('lat', 'Latitude')),
    act('properties.locations', 'lng', WFInput=ref(out('place', 'Location')), WFContentItemPropertyName='Longitude'),
    act('gettext', 'line', WFTextActionText=text(out('iso', 'Text'), ' ', out('lat', 'Latitude'), ' ', out('lng', 'Longitude'))),
    act('appendvariable', WFVariableName='Rows', WFInput=ref(out('line', 'Text'))),
    act('text.match', 'part', text=text(out('iso', 'Text')), WFMatchTextPattern=text(out('span', 'Item from List'))),
    act('setvariable', WFVariableName='Last', WFInput=ref(out('part', 'Matches'))),
    when('month', 0, 8, out('iso', 'Text'), WFConditionalActionString=text(var('Month'))),
    when('month', 1),
    act('text.match', 'ym', text=text(out('iso', 'Text')), WFMatchTextPattern='^.{7}'),
    act('setvariable', WFVariableName='Month', WFInput=ref(out('ym', 'Matches'))),
    act('notification', WFNotificationActionTitle='旅行回顧', WFNotificationActionBody=text('讀到 ', var('Month'))),
    when('month', 2),
    when('has', 2),
    when('same', 2),
    act('repeat.each', GroupingIdentifier=uid('loop'), WFControlFlowMode=2),
    act('gettext', 'all', WFTextActionText=text('timeline-recap\n', var('Rows'))),
    act('setclipboard', WFInput=ref(out('all', 'Text')), WFLocalOnly=True),  # 不經過 iCloud 同步到其他裝置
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
