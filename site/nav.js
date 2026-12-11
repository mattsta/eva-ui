// Navigation data for the eva-ui documentation site: the single source for the
// sidebar, the top bar, search, and the previous / next order.
//
// A page is { name, path, num?, jp?, pager? }. `path` is the page's location
// under site/ without the ".html" extension ("components/button" is
// site/components/button.html). `num` and `jp` are the catalogue number and
// the Japanese label shown in the sidebar and in the page title. A page with
// `pager: false` is listed but is not part of the previous / next walk.
//
// To add a page: add its entry here and create the file. Nothing else needs
// to change.

/** Sidebar sections, in display order. */
export const SECTIONS = [
  {
    id: "docs",
    title: "Getting started",
    pages: [
      { name: "Introduction", path: "docs/introduction" },
      { name: "Installation", path: "docs/installation" },
      { name: "Theming", path: "docs/theming" },
      { name: "Motion and Sound", path: "docs/motion-and-sound" },
      { name: "Typeset", path: "typeset", pager: false },
    ],
  },
  {
    id: "components",
    title: "Components",
    count: true,
    pages: [
      { num: "01", name: "Accordion", jp: "折畳隔壁", path: "components/accordion" },
      { num: "02", name: "Alert", jp: "警戒通達", path: "components/alert" },
      { num: "03", name: "Alert Dialog", jp: "緊急確認", path: "components/alert-dialog" },
      { num: "04", name: "Alert Flash", jp: "警報閃光", path: "components/alert-flash" },
      { num: "05", name: "Area Chart", jp: "面積図", path: "components/area-chart" },
      { num: "06", name: "Bar Chart", jp: "棒図", path: "components/bar-chart" },
      { num: "07", name: "Line Chart", jp: "線図", path: "components/line-chart" },
      { num: "08", name: "Hex Field", jp: "六角場", path: "components/hex-field" },
      { num: "09", name: "Badge", jp: "識別標章", path: "components/badge" },
      { num: "10", name: "Button", jp: "操作釦", path: "components/button" },
      { num: "11", name: "Card", jp: "表示盤", path: "components/card" },
      { num: "12", name: "Checkbox", jp: "検査項目", path: "components/checkbox" },
      { num: "13", name: "Collapsible", jp: "機密開示", path: "components/collapsible" },
      { num: "14", name: "Connectors", jp: "神経接続", path: "components/connectors" },
      { num: "15", name: "Countdown", jp: "活動限界", path: "components/countdown" },
      { num: "16", name: "Dialog", jp: "設定窓", path: "components/dialog" },
      { num: "17", name: "Emergency Hex", jp: "警告板", path: "components/emergency-hex" },
      { num: "18", name: "Emergency", jp: "非常事態", path: "components/emergency" },
      { num: "19", name: "Logic Flow", jp: "論理回路", path: "components/flow" },
      { num: "20", name: "Waveform", jp: "波形", path: "components/waveform" },
      { num: "21", name: "Input & Textarea", jp: "入力欄", path: "components/input" },
      { num: "22", name: "Progress", jp: "進捗棒", path: "components/progress" },
      { num: "23", name: "Meter", jp: "計器", path: "components/meter" },
      { num: "24", name: "Level Bars", jp: "水位柱", path: "components/level-bars" },
      { num: "25", name: "Popover", jp: "詳細照会", path: "components/popover" },
      { num: "26", name: "Radio Group", jp: "選択器", path: "components/radio" },
      { num: "27", name: "Segmented Control", jp: "切替盤", path: "components/segmented-control" },
      { num: "28", name: "Select", jp: "割当選択", path: "components/select" },
      { num: "29", name: "Slider", jp: "調整器", path: "components/slider" },
      { num: "30", name: "Switch", jp: "開閉器", path: "components/switch" },
      { num: "31", name: "Stat Tile", jp: "数値", path: "components/stat-tile" },
      { num: "32", name: "Status Plate", jp: "状態", path: "components/status-plate" },
      { num: "33", name: "Phase Plot", jp: "位相収束", path: "components/phase-plot" },
      { num: "34", name: "Scope", jp: "基準波形", path: "components/scope" },
      { num: "35", name: "Offset Strips", jp: "偏差履歴", path: "components/offset-strips" },
      { num: "36", name: "System Map", jp: "系統図", path: "components/system-map" },
      { num: "37", name: "Tabs", jp: "画面切替", path: "components/tabs" },
      { num: "38", name: "Table", jp: "戦術一覧", path: "components/table" },
      { num: "39", name: "Toast", jp: "速報通知", path: "components/toast" },
      { num: "40", name: "Toggle Group", jp: "回路群", path: "components/toggle-group" },
      { num: "41", name: "Tooltip", jp: "注釈標", path: "components/tooltip" },
    ],
  },
  {
    id: "blocks",
    title: "Blocks",
    count: true,
    pages: [{ num: "42", name: "Sync Block", jp: "同期", path: "blocks/sync-block" }],
  },
];

/** Top bar links. `match` decides which one is marked for a page path. */
export const TOP_NAV = [
  { name: "Docs", path: "docs/introduction", match: (p) => p.startsWith("docs/") },
  { name: "Components", path: "components/index", match: (p) => p.startsWith("components/") },
  { name: "Blocks", path: "blocks/index", match: (p) => p.startsWith("blocks/") },
  { name: "Typeset", path: "typeset", match: (p) => p === "typeset" },
  { name: "Overview", path: "index", match: (p) => p === "index" },
];

/** Every page with its section, in sidebar order. */
export const PAGES = SECTIONS.flatMap((section) =>
  section.pages.map((page) => ({ ...page, section: section.id, sectionTitle: section.title })),
);

/** The pages the previous / next arrows and the pager walk, in order. */
export const PAGER = PAGES.filter((page) => page.pager !== false);

/** The entry for a page path, or null. */
export const findPage = (path) => PAGES.find((page) => page.path === path) || null;

/** The neighbours of a page in the pager order: { prev, next }, each a page or null. */
export function neighbours(path) {
  const at = PAGER.findIndex((page) => page.path === path);
  if (at < 0) return { prev: null, next: null };
  return { prev: PAGER[at - 1] || null, next: PAGER[at + 1] || null };
}
