// eva-ui entry point: registers every element and behaviour module except the
// opt-in ones. Load those separately when a page needs them:
//   js/components/flow.js        with css/components/flow.css
//   js/components/post-layer.js  (WebGPU glow for the modern and mono themes)

// native-HTML primitives: behaviour for author markup
import "./components/dialog.js";
import "./components/popover.js";
import "./components/tooltip.js";
import "./components/tabs.js";
import "./components/toast.js";
import "./components/select.js";
import "./components/input.js";
import "./components/toggle-group.js";

// gauges
import "./components/progress.js";
import "./components/meter.js";
import "./components/level-bars.js";
import "./components/countdown.js";

// charts
import "./components/area-chart.js";
import "./components/bar-chart.js";
import "./components/line-chart.js";

// instruments
import "./components/hex-field.js";
import "./components/waveform.js";
import "./components/sync-block.js"; // also stat-tile, status-plate, phase-plot, scope, offset-strips
import "./components/connectors.js";
import "./components/system-map.js";

// alarms
import "./components/alert-flash.js";
import "./components/emergency-hex.js";
import "./components/emergency.js";

export { EvaElement, define } from "./core/element.js";
export { EVA_THEMES, themeOf, onThemeChange } from "./core/theme.js";
export { playSfx, setSfxEnabled, isSfxEnabled } from "./core/sfx.js";
export { showToast } from "./components/toast.js";
export { openDialog, closeDialog } from "./components/dialog.js";
