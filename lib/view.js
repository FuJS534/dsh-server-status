// 面板视图：只有静态骨架与 data.* 绑定，buildView 本身不做任何采样。
// 数值全靠 data() 回调推送，所以面板重绘不会触发读盘。
export const PANEL_ID = 'status'

export function buildView() {
  return {
    v: 1,
    type: 'stack',
    title: '服务器状态',
    children: [
      { type: 'callout', tone: { $: 'data.tone' }, text: { $: 'data.summary' } },
      { type: 'text', text: { $: 'data.hostLine' }, style: { size: 'caption', weight: 'regular', color: 'gray' } },
      { type: 'metric', label: 'CPU', value: { $: 'data.cpuText' }, tone: { $: 'data.cpuTone' }, caption: { $: 'data.cpuCaption' } },
      { type: 'metric', label: '内存', value: { $: 'data.memText' }, tone: { $: 'data.memTone' }, caption: { $: 'data.memCaption' } },
      { type: 'metric', label: '网络', value: { $: 'data.netText' }, caption: { $: 'data.netCaption' } },
      { type: 'metric', label: '系统盘 /', value: { $: 'data.diskRootText' }, tone: { $: 'data.diskRootTone' }, caption: { $: 'data.diskRootCaption' } },
      { type: 'metric', label: '数据盘 /home', value: { $: 'data.diskHomeText' }, tone: { $: 'data.diskHomeTone' }, caption: { $: 'data.diskHomeCaption' } },
      { type: 'metric', label: '温度', value: { $: 'data.tempText' }, tone: { $: 'data.tempTone' }, caption: { $: 'data.tempCaption' } },
      { type: 'metric', label: '运行时间', value: { $: 'data.uptimeText' }, caption: { $: 'data.updatedText' } },
      { type: 'actions', items: { $: 'data.buttonItems' } },
      { type: 'text', text: '只读 /proc 与 /sys，不启动外部命令；仅在面板打开时采样，关闭即停。', style: { size: 'caption', weight: 'regular', color: 'gray' } },
    ],
  }
}
