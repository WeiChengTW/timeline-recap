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

# 查位置很慢（實測每張約 0.3 秒且受 CLGeocoder 限速），查日期很快（批次幾乎秒回）：
# 1. 只跑 1 次 Find Photos 批次取出全部日期（不進迴圈）
# 2. 用正規表達式把同一時段（例如每天 / 每天 1–3 段 / 每小時）的重複日期壓縮掉，0 迴圈
# 3. 迴圈只轉「有拍照的時段數」，每個時段只抓最多 2 張來查位置，徹底避免轉幾千圈
def find_photos(key, start_out, end_out, limit=None):
    extra = {'WFContentItemLimitEnabled': True, 'WFContentItemLimitNumber': limit} if limit else {}
    return act('filter.photos', key, WFContentItemSortProperty='Date Taken', WFContentItemSortOrder='Oldest First', WFContentItemFilter={
        'WFSerializationType': 'WFContentPredicateTableTemplate',
        'Value': {'WFActionParameterFilterPrefix': 1, 'WFContentPredicateBoundedDate': False, 'WFActionParameterFilterTemplates': [
            row('Date Taken', 1003, {'Date': ref(start_out), 'AnotherDate': ref(end_out)}),
            row('Is a Screenshot', 4, {'Bool': False, 'Unit': 4})]}}, **extra)

actions = [
    act('text.split', 'days', text=ref({'Type': 'ExtensionInput'}), WFTextSeparator='New Lines'),
    act('getitemfromlist', 'a', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='First Item'),
    act('detect.date', 'from', WFInput=ref(out('a', 'Item from List'))),
    act('getitemfromlist', 'b', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='Item At Index', WFItemIndex=2),
    act('detect.date', 'to', WFInput=ref(out('b', 'Item from List'))),
    act('getitemfromlist', 'span', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='Last Item'),  # 取時間前幾個字當一段，由網站決定，例如 ^.{12}
    find_photos('pics', out('from', 'Dates'), out('to', 'Dates')),
    act('count', 'n', WFCountType='Items', WFInput=ref(out('pics', 'Photos')), Input=ref(out('pics', 'Photos'))),
    when('any', 0, 100, out('pics', 'Photos')),
    act('gettext', 'dates', WFTextActionText=text(prop(out('pics', 'Photos'), 'Date Taken', iso=1))),
    act('text.replace', 'pat', WFInput=text(out('span', 'Item from List')), WFReplaceTextFind='^', WFReplaceTextReplace='', WFReplaceTextRegularExpression=False, WFReplaceTextCaseSensitive=False),
    act('text.replace', 'dedup', WFInput=text(out('dates', 'Text')), WFReplaceTextFind=text('(?m)^((', out('pat', 'Updated Text'), r')[^\r\n]*)(?:\r?\n\2[^\r\n]*)+$'), WFReplaceTextReplace='$1', WFReplaceTextRegularExpression=True, WFReplaceTextCaseSensitive=False),
    act('text.replace', 'clean', WFInput=text(out('dedup', 'Updated Text')), WFReplaceTextFind=r'(?m)^(\d{3,4}-\d\d-\d\d)T(\d\d:\d\d):\d\d[^\r\n]*$', WFReplaceTextReplace='$1 $2:00', WFReplaceTextRegularExpression=True, WFReplaceTextCaseSensitive=False),
    act('text.split', 'slots', text=ref(out('clean', 'Updated Text')), WFTextSeparator='New Lines'),
    act('count', 'ns', WFCountType='Items', WFInput=ref(out('slots', 'Split Text')), Input=ref(out('slots', 'Split Text'))),
    act('notification', WFNotificationActionTitle='旅行回顧', WFNotificationActionBody=text('找到 ', out('n', 'Count'), ' 張照片，精簡為 ', out('ns', 'Count'), ' 個時段，開始讀取位置。')),
    act('gettext', 'none', WFTextActionText='-'),
    act('setvariable', WFVariableName='Month', WFInput=ref(out('none', 'Text'))),
    act('repeat.each', GroupingIdentifier=uid('loop'), WFControlFlowMode=0, WFInput=ref(out('slots', 'Split Text'))),
    act('gettext', 'slot', WFTextActionText=text(item)),
    when('month', 0, 8, out('slot', 'Text'), WFConditionalActionString=text(var('Month'))),
    when('month', 1),
    act('text.match', 'ym', text=text(out('slot', 'Text')), WFMatchTextPattern='^.{7}'),
    act('setvariable', WFVariableName='Month', WFInput=ref(out('ym', 'Matches'))),
    act('notification', WFNotificationActionTitle='旅行回顧', WFNotificationActionBody=text('讀到 ', var('Month'))),
    when('month', 2),
    act('detect.date', 'dt', WFInput=ref(out('slot', 'Text'))),
    find_photos('cand', out('dt', 'Dates'), out('to', 'Dates'), limit=2),
    act('getitemfromlist', 'p1', WFInput=ref(out('cand', 'Photos')), WFItemSpecifier='First Item'),
    act('properties.images', 'place1', WFInput=ref(out('p1', 'Item from List')), WFContentItemPropertyName='Location'),
    act('properties.locations', 'lat1', WFInput=ref(out('place1', 'Location')), WFContentItemPropertyName='Latitude'),
    when('has1', 0, 100, out('lat1', 'Latitude')),
    act('properties.locations', 'lng1', WFInput=ref(out('place1', 'Location')), WFContentItemPropertyName='Longitude'),
    act('gettext', 'iso1', WFTextActionText=text(prop(out('p1', 'Item from List'), 'Date Taken', iso=1))),
    act('gettext', 'line1', WFTextActionText=text(out('iso1', 'Text'), ' ', out('lat1', 'Latitude'), ' ', out('lng1', 'Longitude'))),
    act('appendvariable', WFVariableName='Rows', WFInput=ref(out('line1', 'Text'))),
    when('has1', 1),
    act('getitemfromlist', 'p2', WFInput=ref(out('cand', 'Photos')), WFItemSpecifier='Last Item'),
    act('properties.images', 'place2', WFInput=ref(out('p2', 'Item from List')), WFContentItemPropertyName='Location'),
    act('properties.locations', 'lat2', WFInput=ref(out('place2', 'Location')), WFContentItemPropertyName='Latitude'),
    when('has2', 0, 100, out('lat2', 'Latitude')),
    act('properties.locations', 'lng2', WFInput=ref(out('place2', 'Location')), WFContentItemPropertyName='Longitude'),
    act('gettext', 'iso2', WFTextActionText=text(prop(out('p2', 'Item from List'), 'Date Taken', iso=1))),
    act('gettext', 'line2', WFTextActionText=text(out('iso2', 'Text'), ' ', out('lat2', 'Latitude'), ' ', out('lng2', 'Longitude'))),
    act('appendvariable', WFVariableName='Rows', WFInput=ref(out('line2', 'Text'))),
    when('has2', 2),
    when('has1', 2),
    act('repeat.each', GroupingIdentifier=uid('loop'), WFControlFlowMode=2),
    when('any', 2),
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
