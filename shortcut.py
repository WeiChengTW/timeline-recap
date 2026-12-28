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

# 查位置很慢（實測每張約 0.3 秒），查日期幾乎不花時間：
# 1. 兩階段分流：先掃 HEIC（幾乎都有 GPS，記錄完成小時），再掃其他非 png/gif/webp/截圖，跳過已完成小時
# 2. 同一小時最多連查 2 張都沒 GPS 就跳過，避免無 GPS 存圖拖垮整支捷徑
def find_photos(key, *extra):
    return act('filter.photos', key, WFContentItemSortProperty='Date Taken', WFContentItemSortOrder='Oldest First', WFContentItemFilter={
        'WFSerializationType': 'WFContentPredicateTableTemplate',
        'Value': {'WFActionParameterFilterPrefix': 1, 'WFContentPredicateBoundedDate': False, 'WFActionParameterFilterTemplates': [
            row('Date Taken', 1003, {'Date': ref(out('from', 'Dates')), 'AnotherDate': ref(out('to', 'Dates'))}),
            row('Is a Screenshot', 4, {'Bool': False, 'Unit': 4}),
            *extra]}})

def scan(tag, src, record_done, check_done, label):
    iso_k, part_k = f'iso_{tag}', f'part_{tag}'
    place_k, lat_k, lng_k, line_k, ym_k = f'place_{tag}', f'lat_{tag}', f'lng_{tag}', f'line_{tag}', f'ym_{tag}'
    done_check = [
        when(f'done_{tag}', 0, 99, var('Done'), WFConditionalActionString=text('|', out(part_k, 'Matches'), '|')),
        act('setvariable', WFVariableName='Last', WFInput=ref(out(part_k, 'Matches'))),
        when(f'done_{tag}', 1),
    ] if check_done else []
    done_record = [
        act('gettext', f'doneadd_{tag}', WFTextActionText=text(var('Done'), out(part_k, 'Matches'), '|')),
        act('setvariable', WFVariableName='Done', WFInput=ref(out(f'doneadd_{tag}', 'Text'))),
    ] if record_done else []
    done_end = [when(f'done_{tag}', 2)] if check_done else []
    return [
        act('setvariable', WFVariableName='Last', WFInput=ref(out('none', 'Text'))),
        act('setvariable', WFVariableName='Tried', WFInput=ref(out('none', 'Text'))),
        act('setvariable', WFVariableName='Month', WFInput=ref(out('none', 'Text'))),
        act('repeat.each', GroupingIdentifier=uid(f'loop_{tag}'), WFControlFlowMode=0, WFInput=ref(src)),
        act('gettext', iso_k, WFTextActionText=text(prop(item, 'Date Taken', iso=1))),
        when(f'same_{tag}', 0, 8, out(iso_k, 'Text'), WFConditionalActionString=text(var('Last'))),  # 開頭一樣：這一小時已經處理完
        when(f'same_{tag}', 1),
        act('text.match', part_k, text=text(out(iso_k, 'Text')), WFMatchTextPattern=text(out('span', 'Item from List'))),
        *done_check,
        act('properties.images', place_k, WFInput=ref(item), WFContentItemPropertyName='Location'),
        act('properties.locations', lat_k, WFInput=ref(out(place_k, 'Location')), WFContentItemPropertyName='Latitude'),
        when(f'has_{tag}', 0, 100, out(lat_k, 'Latitude')),
        act('properties.locations', lng_k, WFInput=ref(out(place_k, 'Location')), WFContentItemPropertyName='Longitude'),
        act('gettext', line_k, WFTextActionText=text(out(iso_k, 'Text'), ' ', out(lat_k, 'Latitude'), ' ', out(lng_k, 'Longitude'))),
        act('appendvariable', WFVariableName='Rows', WFInput=ref(out(line_k, 'Text'))),
        act('setvariable', WFVariableName='Last', WFInput=ref(out(part_k, 'Matches'))),
        *done_record,
        when(f'month_{tag}', 0, 8, out(iso_k, 'Text'), WFConditionalActionString=text(var('Month'))),
        when(f'month_{tag}', 1),
        act('text.match', ym_k, text=text(out(iso_k, 'Text')), WFMatchTextPattern='^.{7}'),
        act('setvariable', WFVariableName='Month', WFInput=ref(out(ym_k, 'Matches'))),
        act('notification', WFNotificationActionTitle='旅行回顧', WFNotificationActionBody=text(label, var('Month'))),
        when(f'month_{tag}', 2),
        when(f'has_{tag}', 1),  # 沒位置：同小時最多連試 2 張就鎖定
        when(f'tried_{tag}', 0, 8, out(iso_k, 'Text'), WFConditionalActionString=text(var('Tried'))),
        act('setvariable', WFVariableName='Last', WFInput=ref(out(part_k, 'Matches'))),
        when(f'tried_{tag}', 1),
        act('setvariable', WFVariableName='Tried', WFInput=ref(out(part_k, 'Matches'))),
        when(f'tried_{tag}', 2),
        when(f'has_{tag}', 2),
        *done_end,
        when(f'same_{tag}', 2),
        act('repeat.each', GroupingIdentifier=uid(f'loop_{tag}'), WFControlFlowMode=2),
    ]

actions = [
    act('text.split', 'days', text=ref({'Type': 'ExtensionInput'}), WFTextSeparator='New Lines'),
    act('getitemfromlist', 'a', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='First Item'),
    act('detect.date', 'from', WFInput=ref(out('a', 'Item from List'))),
    act('getitemfromlist', 'b', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='Item At Index', WFItemIndex=2),
    act('detect.date', 'to', WFInput=ref(out('b', 'Item from List'))),
    act('getitemfromlist', 'span', WFInput=ref(out('days', 'Split Text')), WFItemSpecifier='Last Item'),  # 取時間前幾個字當一段，由網站決定，例如 ^.{13} 是一小時
    find_photos('heic', row('File Extension', 4, {'String': 'heic', 'Unit': 4})),
    find_photos('rest', *(row('File Extension', 5, {'String': ext, 'Unit': 4}) for ext in ('heic', 'png', 'gif', 'webp'))),
    act('count', 'n1', WFCountType='Items', WFInput=ref(out('heic', 'Photos')), Input=ref(out('heic', 'Photos'))),
    act('count', 'n2', WFCountType='Items', WFInput=ref(out('rest', 'Photos')), Input=ref(out('rest', 'Photos'))),
    act('notification', WFNotificationActionTitle='旅行回顧', WFNotificationActionBody=text('找到 ', out('n1', 'Count'), ' 張 HEIC、', out('n2', 'Count'), ' 張其他照片，開始讀取。照片多要幾分鐘，請不要關掉「捷徑」。')),
    act('gettext', 'bar', WFTextActionText='|'),
    act('setvariable', WFVariableName='Done', WFInput=ref(out('bar', 'Text'))),
    act('gettext', 'none', WFTextActionText='-'),
    *scan('1', out('heic', 'Photos'), record_done=True, check_done=False, label='讀到 '),
    *scan('2', out('rest', 'Photos'), record_done=False, check_done=True, label='補讀 '),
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
