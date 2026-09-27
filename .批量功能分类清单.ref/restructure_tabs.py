# -*- coding: utf-8 -*-
"""按用户新分类重构 BatchDailyTasks.vue 的批量功能列表标签页。
只调整 pane/按钮顺序与显示文字，按钮属性（@click/:disabled/:title）原样保留。"""
import re
import sys

PATH = r"D:\App Data\IDEA\xyzw\xyzw_web_helper\src\views\BatchDailyTasks.vue"

with open(PATH, encoding="utf-8") as f:
    src = f.read()

# ---------- 定位 <n-tabs ...> ... </n-tabs>（批量功能列表区域） ----------
tabs_start = src.index("<n-tabs")
tabs_end = src.index("</n-tabs>") + len("</n-tabs>")
tabs_block = src[tabs_start:tabs_end]

# ---------- 按 name 切分 pane ----------
pane_re = re.compile(r'<n-tab-pane name="([^"]+)" tab="([^"]+)">', re.S)
matches = list(pane_re.finditer(tabs_block))
panes = {}
for i, m in enumerate(matches):
    start = m.start()
    end = matches[i + 1].start() if i + 1 < len(matches) else tabs_block.index("</n-tabs>")
    body = tabs_block[m.end():end]
    # 去掉尾部 </n-tab-pane>
    body = body[: body.rindex("</n-tab-pane>")]
    panes[m.group(1)] = {"tab": m.group(2), "body": body}

assert set(panes) == {"daily", "dungeon", "pet", "weirdTower", "resource", "legacy", "camp", "monthly"}, panes.keys()

# ---------- 从 daily/dungeon/resource 提取按钮块（按 @click 索引） ----------
# popselect（竞猜选项下拉）整体作为一个单元保留
popselect_re = re.compile(r"<n-popselect\b.*?</n-popselect>", re.S)
btn_re = re.compile(r"<n-button\b.*?</n-button>", re.S)
click_re = re.compile(r'@click="([^"]+)"')

buttons = {}
units = {}
for pane_name in ("daily", "dungeon", "resource"):
    body = panes[pane_name]["body"]
    # 先摘出 popselect 整块，避免内部嵌套 n-button 干扰
    def _stash(m):
        units[f"popselect:{pane_name}:{m.start()}"] = m.group(0)
        return f"<!--STASHED:{pane_name}:{m.start()}-->"
    body = popselect_re.sub(_stash, body)
    for m in btn_re.finditer(body):
        block = m.group(0)
        cm = click_re.search(block)
        assert cm, block[:200]
        key = cm.group(1)
        assert key not in buttons, f"duplicate handler {key}"
        buttons[key] = block
    # 记录该 pane 摘出的 popselect（副本页只有一个竞猜下拉）
    stashed = [v for k, v in units.items() if k.startswith(f"popselect:{pane_name}:")]
    if stashed:
        panes[pane_name]["popselect"] = stashed[0]

# ---------- 新布局：handler -> (新标签) ，按新顺序排列 ----------
LAYOUT = [
    ("daily", "日常", [
        ("batchAddHangUpTime", "一键加钟"),
        ("claimHangUpRewards", "领取挂机"),
        ("resetBottles", "重置罐子"),
        ("batchlingguanzi", "领取罐子"),
        ("batchclubsign", "俱乐部签到"),
        ("batcharenafight", "竞技场3次"),
        ("store_purchase", "黑市采购"),
        ("collection_claimfreereward", "领取珍宝阁"),
        ("batchGenieSweep", "灯神扫荡"),
    ]),
    ("weekly", "周常", [
        ("activity_claimweeklyfree", "领取单周福利"),
        ("batchStudy", "一键答题"),
        ("legion_storebuygoods", "盐锭买四圣碎片"),
        ("legionStoreBuySkinCoins", "盐锭买皮肤币"),
    ]),
    ("dungeon", "副本", [
        ("batchmengjing", "一键梦境"),
        ("batchBuyDreamItems", "购买梦境商品"),
        ("climbTower", "一键爬塔"),
        ("skinChallenge", "换皮闯关"),
        ("batchMatchAppointment", "比赛预约"),
        ("batchApexGuess", "逐鹿盐山竞猜"),
        ("@popselect@", "咸鱼神杯竞猜下拉"),  # 占位：原样保留的竞猜选项下拉
        ("batchSummerAllStarVote", "咸鱼神杯投票"),
    ]),
    ("resourceUse", "资源使用", [
        ("openHelperModal('box')", "批量开箱"),
        ("openHelperModal('pointsBox')", "按积分开箱"),
        ("batchClaimBoxPointReward", "领取宝箱积分"),
        ("openHelperModal('fish')", "批量钓鱼"),
        ("openHelperModal('recruit')", "批量招募"),
    ]),
    ("resourceClaim", "资源领取", [
        ("batchHeroUpgrade", "一键英雄升星"),
        ("batchFishSpiritUpgrade", "一键鱼灵升星"),
        ("batchBookUpgrade", "一键图鉴升星"),
        ("batchClaimStarRewards", "一键领取图鉴奖励"),
        ("batchMarkMailRead", "领取邮件并已读"),
        ("batchDeleteReadMails", "一键邮件删除"),
        ("batchClaimPeachTasks", "一键领取蟠桃园任务"),
        ("batchClaimNightmareCompass", "十殿罗盘奖励领取"),
    ]),
]

kept_panes = ["pet", "weirdTower", "legacy", "camp", "monthly"]

# 校验：需要重组的 handler 全部存在
needed = [h for _, _, items in LAYOUT for h, _ in items if h != "@popselect@"]
missing = [h for h in needed if h not in buttons]
assert not missing, f"missing handlers: {missing}"
# 校验：重组覆盖数 + 保留 pane 数 == 原 33 按钮 + 保留 pane 原Content
assert len(buttons) == 33, len(buttons)


def relabel(block, new_label):
    """替换按钮块内 opening tag 之后的文字内容。"""
    open_end = block.index(">", block.index("<n-button")) + 1
    close_start = block.rindex("</n-button>")
    return block[:open_end] + "\n                    " + new_label + "\n                " + block[close_start:]


new_panes_html = []
for tab_value, tab_label, items in LAYOUT:
    inner = "\n"
    if tab_value == "dungeon":
        inner += '              <div class="dungeon-task-grid">\n'
        btn_indent = "                "
    else:
        inner += "              <n-space>\n"
        btn_indent = "                "
    for handler, label in items:
        if handler == "@popselect@":
            inner += panes["dungeon"]["popselect"] + "\n"
            continue
        block = relabel(buttons[handler], label)
        inner += block + "\n"
    if tab_value == "dungeon":
        inner += "              </div>\n"
    else:
        inner += "              </n-space>\n"
    new_panes_html.append(
        f'            <n-tab-pane name="{tab_value}" tab="{tab_label}">{inner}'
        "            </n-tab-pane>"
    )

for name in kept_panes:
    new_panes_html.append(
        f'<n-tab-pane name="{name}" tab="{panes[name]["tab"]}">{panes[name]["body"]}</n-tab-pane>'
    )

new_tabs_block = tabs_block[: matches[0].start()] + "\n".join(new_panes_html) + "\n          "

src_new = src[:tabs_start] + new_tabs_block + src[tabs_end:]
with open(PATH, "w", encoding="utf-8", newline="\n") as f:
    f.write(src_new)

print("OK: panes rebuilt =", [t for t, _, _ in LAYOUT] + kept_panes)
