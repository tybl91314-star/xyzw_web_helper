# -*- coding: utf-8 -*-
"""生成《批量功能分类清单》xlsx：按 BatchDailyTasks.vue 实际标签页分组填前3列，后3列留空。"""
try:
    import openpyxl
except ImportError:
    import subprocess, sys
    subprocess.check_call([sys.executable, "-m", "pip", "install", "--quiet", "openpyxl>=3.1.0"])
    import openpyxl

from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

OUTPUT = r"D:\App Data\IDEA\xyzw\xyzw_web_helper\批量功能分类清单.xlsx"

def xl_color(css_hex: str) -> str:
    value = css_hex.removeprefix("#").upper()
    if len(value) != 6:
        raise ValueError(f"Expected #RRGGBB, got: {css_hex}")
    return "FF" + value

XL_HEADER_BG = xl_color("#4472C4")
XL_HEADER_FG = xl_color("#FFFFFF")
XL_LIGHT_BG = xl_color("#D9E2F3")
XL_BORDER = xl_color("#BFBFBF")

# 原分类：BatchDailyTasks.vue「批量功能列表」实际标签页与按钮顺序
GROUPS = {
    "日常": [
        "领取挂机", "一键加钟", "重置罐子", "一键领取罐子", "一键俱乐部签到",
        "一键答题", "一键竞技场战斗3次", "一键黑市采购", "一键领取珍宝阁",
        "一键领取单周福利", "一键灯神扫荡",
    ],
    "副本": [
        "一键爬塔", "一键领取蟠桃园任务", "一键梦境", "一键购买梦境商品",
        "一键换皮闯关", "比赛预约", "逐鹿盐山竞猜", "咸鱼神杯全明星投票",
    ],
    "宠物": ["宠物一键合成", "宠物图鉴激活", "宠物高收益首红"],
    "怪异塔": ["一键爬怪异塔", "一键怪异塔道具合成"],
    "资源": [
        "批量开箱", "按积分开箱", "领取宝箱积分", "批量钓鱼", "批量招募",
        "一键英雄升星", "一键鱼灵升星", "一键图鉴升星", "一键领取图鉴奖励",
        "十殿罗盘奖励领取", "领取邮件并已读", "一键邮件删除",
        "一键购买四圣碎片", "一键购买俱乐部5皮肤币",
    ],
    "功法": ["批量功法残卷领取", "批量功法残卷赠送"],
    "营地": ["一键攻打", "一键攻打空投", "声望升级任务领取", "一键篝火抽奖"],
    "月度": ["一键钓鱼补齐", "一键竞技场补齐", "月赛助威"],
}

wb = openpyxl.Workbook()
wb.properties.title = "批量功能分类清单"
ws = wb.active
ws.title = "功能清单"

# 锚点：第1行表头，第2行起数据
HEADERS = ["原分类", "分类中的顺序", "原功能名称", "新分类", "新分类中的顺序", "新功能名称"]
for col, name in enumerate(HEADERS, start=1):
    cell = ws.cell(row=1, column=col, value=name)
    cell.font = Font(bold=True, color=XL_HEADER_FG)
    cell.fill = PatternFill("solid", fgColor=XL_HEADER_BG)
    cell.alignment = Alignment(horizontal="center", vertical="center")
    cell.border = Border(bottom=Side(style="thin", color=XL_BORDER))

thin_side = Side(style="thin", color=XL_BORDER)
data_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

rows = []
for category, names in GROUPS.items():
    for idx, name in enumerate(names, start=1):
        rows.append((category, idx, name))

for i, (category, idx, name) in enumerate(rows):
    r = 2 + i
    ws.cell(row=r, column=1, value=category)
    ws.cell(row=r, column=2, value=idx)
    ws.cell(row=r, column=3, value=name)
    for col in range(1, 7):
        cell = ws.cell(row=r, column=col)
        cell.border = data_border
        if col in (2, 5):
            cell.alignment = Alignment(horizontal="center", vertical="center")
            cell.number_format = "0"
        else:
            cell.alignment = Alignment(horizontal="left", vertical="center")
    if i % 2 == 1:
        for col in range(1, 7):
            ws.cell(row=r, column=col).fill = PatternFill("solid", fgColor=XL_LIGHT_BG)

widths = {"A": 12, "B": 14, "C": 24, "D": 12, "E": 16, "F": 24}
for col, w in widths.items():
    ws.column_dimensions[col].width = w
ws.freeze_panes = "A2"
ws.auto_filter.ref = f"A1:F{1 + len(rows)}"

wb.save(OUTPUT)
print("saved:", OUTPUT, "rows:", len(rows))
