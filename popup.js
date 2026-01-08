const MODE_SOLID = 'solid';
const MODE_GRADIENT = 'gradient';
const DEFAULT_PRIMARY_COLOR = '#FACC15';
const DEFAULT_SECONDARY_COLOR = '#60A5FA';
const DEFAULT_OPACITY = 1;
const DEFAULT_DIRECTION = 'to bottom';
const MAX_RECENT_STYLES = 2;
const NO_RECEIVER_ERROR = 'Receiving end does not exist.';

const GRADIENT_DIRECTIONS = ['to bottom', 'to right', '135deg', '45deg'];
const GRADIENT_DIRECTION_LABELS = {
  'to bottom': '上 → 下',
  'to right': '左 → 右',
  '135deg': '↘ 斜向',
  '45deg': '↗ 斜向'
};

const STORAGE_DEFAULTS = {
  recentStyles: [],
  siteStyleMap: {},
  recentColors: [],
  siteColorMap: {}
};

const PRESET_STYLES = [
  { label: '朝阳', description: '#FACC15', style: createSolidStyle('#FACC15') },
  { label: '晴天', description: '#60A5FA', style: createSolidStyle('#60A5FA') },
  { label: '海湾', description: '#22D3EE', style: createSolidStyle('#22D3EE') },
  { label: '暮紫', description: '#A855F7', style: createSolidStyle('#A855F7') },
  { label: '樱粉', description: '#F472B6', style: createSolidStyle('#F472B6') },
  { label: '薄荷', description: '#34D399', style: createSolidStyle('#34D399') },
  { label: '雾灰', description: '#E5E7EB', style: createSolidStyle('#E5E7EB') },
  {
    label: '极光',
    description: '#2DD4BF → #6366F1',
    style: createGradientStyle('#2DD4BF', '#6366F1', '45deg')
  },
  {
    label: '落日',
    description: '#F97316 → #EC4899',
    style: createGradientStyle('#F97316', '#EC4899', '135deg')
  },
  {
    label: '海岸线',
    description: '#0EA5E9 → #22D3EE',
    style: createGradientStyle('#0EA5E9', '#22D3EE', 'to right')
  }
];

const state = {
  tabId: null,
  url: null,
  host: null,
  contentScriptReady: false,
  recentStyles: [],
  siteStyleMap: {},
  lastAppliedStyle: null,
  mode: MODE_SOLID,
  customPrimary: DEFAULT_PRIMARY_COLOR,
  customSecondary: DEFAULT_SECONDARY_COLOR,
  gradientDirection: DEFAULT_DIRECTION,
  opacity: DEFAULT_OPACITY
};

const elements = {};
let isSyncingControls = false;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  cacheElements();
  hydrateInitialControls();
  renderPresetStyles();
  attachEventListeners();

  try {
    await bootstrapActiveTab();
  } catch (error) {
    console.error('[popup] 初始化失败', error);
    showStatus('扩展初始化失败，请重新打开弹窗。', 'error');
    disableInteractiveElements();
  }
}

function cacheElements() {
  elements.presetStyles = document.getElementById('presetColors');
  elements.recentStyles = document.getElementById('recentStyles');
  elements.modeRadios = document.querySelectorAll('input[name="styleMode"]');
  elements.customColorPrimary = document.getElementById('customColorPrimary');
  elements.customColorPrimaryValue = document.getElementById('customColorPrimaryValue');
  elements.customColorSecondaryWrapper = document.getElementById('customColorSecondaryWrapper');
  elements.customColorSecondary = document.getElementById('customColorSecondary');
  elements.customColorSecondaryValue = document.getElementById('customColorSecondaryValue');
  elements.gradientControls = document.getElementById('gradientControls');
  elements.gradientDirection = document.getElementById('gradientDirection');
  elements.opacityRange = document.getElementById('opacityRange');
  elements.opacityValue = document.getElementById('opacityValue');
  elements.rememberSite = document.getElementById('rememberSite');
  elements.resetStyle = document.getElementById('resetColor');
  elements.status = document.getElementById('status');
  elements.siteInfo = document.getElementById('siteInfo');
}

function hydrateInitialControls() {
  isSyncingControls = true;
  setMode(state.mode, { apply: false });

  if (elements.customColorPrimary) {
    elements.customColorPrimary.value = state.customPrimary;
    updateCustomPrimaryValue(state.customPrimary);
  }

  if (elements.customColorSecondary) {
    elements.customColorSecondary.value = state.customSecondary;
    updateCustomSecondaryValue(state.customSecondary);
  }

  if (elements.gradientDirection) {
    elements.gradientDirection.value = state.gradientDirection;
  }

  if (elements.opacityRange) {
    elements.opacityRange.value = Math.round(state.opacity * 100);
  }

  updateOpacityLabel(state.opacity);
  isSyncingControls = false;
}

async function bootstrapActiveTab() {
  const tab = await getActiveTab();
  if (!tab || !tab.id || !isUrlSupported(tab.url)) {
    handleUnsupportedTab(tab?.url);
    return;
  }

  state.tabId = tab.id;
  state.url = tab.url;
  state.host = extractHost(tab.url);
  if (elements.siteInfo && state.host) {
    elements.siteInfo.textContent = `当前页面：${state.host}`;
  }

  const stored = await storageGet(STORAGE_DEFAULTS);
  state.recentStyles = sanitizeStoredStyles(stored.recentStyles);
  state.siteStyleMap = sanitizeSiteStyleMap(stored.siteStyleMap);

  let migrated = false;

  if (!state.recentStyles.length && Array.isArray(stored.recentColors) && stored.recentColors.length) {
    state.recentStyles = sanitizeStoredStyles(stored.recentColors.map(color => createSolidStyle(color)));
    migrated = true;
  }

  if (!Object.keys(state.siteStyleMap).length && stored.siteColorMap && typeof stored.siteColorMap === 'object') {
    const migratedMap = {};
    Object.entries(stored.siteColorMap).forEach(([host, color]) => {
      const normalized = normalizeStyle({ type: MODE_SOLID, color });
      if (normalized) {
        migratedMap[host] = normalized;
      }
    });
    if (Object.keys(migratedMap).length) {
      state.siteStyleMap = migratedMap;
      migrated = true;
    }
  }

  if (migrated) {
    await storageSet({ recentStyles: state.recentStyles, siteStyleMap: state.siteStyleMap });
    await storageRemove(['recentColors', 'siteColorMap']);
  }

  renderRecentStyles();

  const savedStyle = state.siteStyleMap[state.host];
  if (savedStyle) {
    if (elements.rememberSite) {
      elements.rememberSite.checked = true;
    }
    await applyStyle(savedStyle, { quiet: true, updateRecents: false, saveSite: false });
    showStatus(`已自动应用 ${formatStyleDescription(savedStyle)}`, 'info');
  }
}

function renderPresetStyles() {
  if (!elements.presetStyles) return;
  elements.presetStyles.innerHTML = '';
  PRESET_STYLES.forEach(preset => {
    const button = createStyleButton(preset.style, {
      title: preset.label,
      subtitle: preset.description,
      tooltip: formatStyleDescription(preset.style)
    });
    elements.presetStyles.appendChild(button);
  });
}

function renderRecentStyles() {
  if (!elements.recentStyles) return;
  elements.recentStyles.innerHTML = '';
  elements.recentStyles.classList.remove('is-empty');

  if (!state.recentStyles.length) {
    elements.recentStyles.classList.add('is-empty');
    const placeholder = document.createElement('div');
    placeholder.className = 'empty-placeholder';
    placeholder.textContent = elements.recentStyles.dataset.emptyText || '暂无记录';
    elements.recentStyles.appendChild(placeholder);
    return;
  }

  state.recentStyles.forEach(style => {
    const button = createStyleButton(style, {
      title: styleToTypeLabel(style),
      subtitle: styleToSubtitle(style),
      tooltip: formatStyleDescription(style)
    });
    elements.recentStyles.appendChild(button);
  });
}

function createStyleButton(style, meta = {}) {
  const normalized = normalizeStyle(style);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'color-swatch';
  button.dataset.style = serializeStyle(normalized);
  button.dataset.styleKey = styleToKey(normalized);
  button.style.setProperty('--swatch-color', styleToPreview(normalized));
  button.title = meta.tooltip || formatStyleDescription(normalized);

  const labelWrapper = document.createElement('span');
  labelWrapper.className = 'color-label';

  const nameSpan = document.createElement('span');
  nameSpan.className = 'color-name';
  nameSpan.textContent = meta.title || styleToTypeLabel(normalized);

  const codeSpan = document.createElement('span');
  codeSpan.className = 'color-code';
  codeSpan.textContent = meta.subtitle || styleToSubtitle(normalized);

  labelWrapper.appendChild(nameSpan);
  labelWrapper.appendChild(codeSpan);
  button.appendChild(labelWrapper);

  return button;
}

function attachEventListeners() {
  // 键盘快捷键支持
  document.addEventListener('keydown', handleKeyboardShortcut);

  elements.presetStyles?.addEventListener('click', event => {
    const button = event.target.closest('button[data-style]');
    if (!button) return;
    const style = parseStyle(button.dataset.style);
    if (style) {
      applyStyle(style);
    }
  });

  elements.recentStyles?.addEventListener('click', event => {
    const button = event.target.closest('button[data-style]');
    if (!button) return;
    const style = parseStyle(button.dataset.style);
    if (style) {
      applyStyle(style);
    }
  });

  elements.modeRadios?.forEach(radio => {
    radio.addEventListener('change', event => {
      if (isSyncingControls || !event.target.checked) return;
      setMode(event.target.value, { apply: true });
    });
  });

  elements.customColorPrimary?.addEventListener('input', event => {
    if (isSyncingControls) return;
    const color = normalizeColor(event.target.value);
    state.customPrimary = color || state.customPrimary;
    updateCustomPrimaryValue(color);
    applyStyle(buildStyleFromCurrentInputs(), { quiet: true, updateRecents: false, saveSite: false });
  });

  elements.customColorPrimary?.addEventListener('change', event => {
    if (isSyncingControls) return;
    const color = normalizeColor(event.target.value);
    state.customPrimary = color || state.customPrimary;
    updateCustomPrimaryValue(color);
    applyStyle(buildStyleFromCurrentInputs(), { updateRecents: true, saveSite: true });
  });

  elements.customColorSecondary?.addEventListener('input', event => {
    if (isSyncingControls) return;
    const color = normalizeColor(event.target.value);
    state.customSecondary = color || state.customSecondary;
    updateCustomSecondaryValue(color);
    applyStyle(buildStyleFromCurrentInputs(), { quiet: true, updateRecents: false, saveSite: false });
  });

  elements.customColorSecondary?.addEventListener('change', event => {
    if (isSyncingControls) return;
    const color = normalizeColor(event.target.value);
    state.customSecondary = color || state.customSecondary;
    updateCustomSecondaryValue(color);
    applyStyle(buildStyleFromCurrentInputs(), { updateRecents: true, saveSite: true });
  });

  elements.gradientDirection?.addEventListener('change', event => {
    if (isSyncingControls) return;
    state.gradientDirection = normalizeDirection(event.target.value);
    applyStyle(buildStyleFromCurrentInputs());
  });

  elements.opacityRange?.addEventListener('input', event => {
    if (isSyncingControls) return;
    const percent = clamp(Number(event.target.value), 0, 100);
    state.opacity = percent / 100;
    updateOpacityLabel(state.opacity);
    applyStyle(buildStyleFromCurrentInputs(), { quiet: true, updateRecents: false, saveSite: false });
  });

  elements.opacityRange?.addEventListener('change', event => {
    if (isSyncingControls) return;
    const percent = clamp(Number(event.target.value), 0, 100);
    state.opacity = percent / 100;
    updateOpacityLabel(state.opacity);
    applyStyle(buildStyleFromCurrentInputs(), { updateRecents: true, saveSite: true });
  });

  elements.rememberSite?.addEventListener('change', async event => {
    if (isSyncingControls || !state.host) return;
    if (event.target.checked) {
      if (state.lastAppliedStyle) {
        await saveStyleForSite(state.lastAppliedStyle);
        showStatus('已记住此站点的样式，后续会自动应用。', 'success');
      } else {
        showStatus('请选择样式后再启用记住功能。', 'info');
      }
    } else {
      await clearSavedStyleForSite();
      showStatus('已停止记住此站点的样式。', 'info');
    }
  });

  elements.resetStyle?.addEventListener('click', () => {
    applyStyle(null, { quiet: false });
  });
}

async function applyStyle(style, options = {}) {
  if (!state.tabId) return;
  const { quiet = false, updateRecents = true, saveSite = true } = options;
  const isReset = !style;

  try {
    await ensureContentScript();

    if (isReset) {
      await sendTabMessage(state.tabId, { type: 'RESET_STYLE' });
      state.lastAppliedStyle = null;
      highlightSelectedStyle(null);
      if (!quiet) {
        showStatus('已恢复默认背景。', 'info');
      }
      if (elements.rememberSite) {
        elements.rememberSite.checked = false;
      }
      await clearSavedStyleForSite();
      return;
    }

    const normalized = normalizeStyle(style);
    if (!normalized) {
      showStatus('样式无效，请重新选择。', 'error');
      return;
    }
    await sendTabMessage(state.tabId, { type: 'APPLY_STYLE', style: normalized });
    state.lastAppliedStyle = normalized;
    highlightSelectedStyle(normalized);
    updateCustomControlsFromStyle(normalized);

    if (!quiet) {
      showStatus(`已应用 ${formatStyleDescription(normalized)}`, 'success');
    }

    if (updateRecents) {
      await saveRecentStyle(normalized);
    }

    if (saveSite && elements.rememberSite?.checked) {
      await saveStyleForSite(normalized);
    }
  } catch (error) {
    console.error('[popup] applyStyle error', error);
    const message = formatChromeError(error) || '样式应用失败，请换个页面再试。';
    showStatus(message, 'error');
    if (isRestrictedError(error)) {
      disableInteractiveElements();
    }
  }
}

async function ensureContentScript() {
  if (state.contentScriptReady) return;
  try {
    await sendTabMessage(state.tabId, { type: 'PING' });
    state.contentScriptReady = true;
  } catch (error) {
    if (!isNoReceiverError(error)) {
      throw error;
    }
    await executeContentScript(state.tabId);
    await sendTabMessage(state.tabId, { type: 'PING' });
    state.contentScriptReady = true;
  }
}

async function saveRecentStyle(style) {
  const normalized = cloneStyle(normalizeStyle(style));
  if (!normalized) return;
  const key = styleToKey(normalized);
  const unique = [normalized, ...state.recentStyles.filter(item => styleToKey(item) !== key)];
  const next = unique.slice(0, MAX_RECENT_STYLES);
  if (areStyleListsEqual(next, state.recentStyles)) {
    state.recentStyles = next;
    return;
  }
  state.recentStyles = next;
  await storageSet({ recentStyles: state.recentStyles });
  renderRecentStyles();
}

async function saveStyleForSite(style) {
  if (!state.host) return;
  const normalized = cloneStyle(normalizeStyle(style));
  if (!normalized) return;
  const current = state.siteStyleMap[state.host];
  if (current && styleToKey(current) === styleToKey(normalized)) {
    return;
  }
  state.siteStyleMap[state.host] = normalized;
  await storageSet({ siteStyleMap: state.siteStyleMap });
}

async function clearSavedStyleForSite() {
  if (!state.host) return;
  if (state.siteStyleMap[state.host]) {
    delete state.siteStyleMap[state.host];
    await storageSet({ siteStyleMap: state.siteStyleMap });
  }
}

function highlightSelectedStyle(style) {
  const targetKey = style ? styleToKey(style) : null;
  document.querySelectorAll('.color-swatch').forEach(button => {
    if (targetKey && button.dataset.styleKey === targetKey) {
      button.classList.add('is-active');
    } else {
      button.classList.remove('is-active');
    }
  });
}

function setMode(mode, { apply = false } = {}) {
  const normalizedMode = mode === MODE_GRADIENT ? MODE_GRADIENT : MODE_SOLID;
  state.mode = normalizedMode;

  elements.modeRadios?.forEach(radio => {
    const isActive = radio.value === normalizedMode;
    radio.checked = isActive;
    const label = radio.closest('.mode-option');
    if (label) {
      label.classList.toggle('is-active', isActive);
    }
  });

  toggleGradientControls(normalizedMode === MODE_GRADIENT);

  if (apply) {
    applyStyle(buildStyleFromCurrentInputs());
  }
}

function toggleGradientControls(isGradient) {
  if (elements.customColorSecondaryWrapper) {
    elements.customColorSecondaryWrapper.hidden = !isGradient;
  }
  if (elements.gradientControls) {
    elements.gradientControls.hidden = !isGradient;
  }
}

function updateCustomControlsFromStyle(style) {
  const normalized = normalizeStyle(style);
  if (!normalized) return;

  isSyncingControls = true;
  setMode(normalized.type, { apply: false });
  state.opacity = normalized.alpha;

  if (normalized.type === MODE_SOLID) {
    state.customPrimary = normalized.color;
  } else {
    state.customPrimary = normalized.colors[0];
    state.customSecondary = normalized.colors[1];
    state.gradientDirection = normalized.direction;
    if (elements.gradientDirection) {
      elements.gradientDirection.value = normalized.direction;
    }
  }

  if (elements.customColorPrimary) {
    elements.customColorPrimary.value = state.customPrimary;
  }
  updateCustomPrimaryValue(state.customPrimary);

  if (elements.customColorSecondary) {
    elements.customColorSecondary.value = state.customSecondary;
  }
  updateCustomSecondaryValue(state.customSecondary);

  if (elements.opacityRange) {
    elements.opacityRange.value = Math.round(state.opacity * 100);
  }
  updateOpacityLabel(state.opacity);

  isSyncingControls = false;
}

function buildStyleFromCurrentInputs() {
  if (state.mode === MODE_GRADIENT) {
    return normalizeStyle({
      type: MODE_GRADIENT,
      colors: [state.customPrimary, state.customSecondary],
      direction: state.gradientDirection,
      alpha: state.opacity
    });
  }

  return normalizeStyle({
    type: MODE_SOLID,
    color: state.customPrimary,
    alpha: state.opacity
  });
}

function updateCustomPrimaryValue(color) {
  if (!elements.customColorPrimaryValue) return;
  elements.customColorPrimaryValue.textContent = normalizeColor(color) || '#------';
}

function updateCustomSecondaryValue(color) {
  if (!elements.customColorSecondaryValue) return;
  elements.customColorSecondaryValue.textContent = normalizeColor(color) || '#------';
}

function updateOpacityLabel(value = state.opacity) {
  if (!elements.opacityValue) return;
  const percent = Math.round(clamp(value, 0, 1) * 100);
  elements.opacityValue.textContent = `${percent}%`;
  elements.opacityRange?.setAttribute('aria-valuenow', String(percent));
}

function showStatus(message, variant = 'info') {
  if (!elements.status) return;
  elements.status.textContent = message;
  elements.status.className = `status status--${variant}`;
  elements.status.hidden = false;
}

function disableInteractiveElements() {
  document.body.classList.add('is-disabled');
  document.querySelectorAll('button, input, select').forEach(element => {
    element.disabled = true;
  });
}

function handleUnsupportedTab(url) {
  if (elements.siteInfo) {
    elements.siteInfo.textContent = url ? `当前页面无法使用：${url}` : '当前页面无法使用';
  }
  showStatus('此页面不能注入脚本，请切换到普通网页后再试。', 'error');
  disableInteractiveElements();
}

function extractHost(url) {
  try {
    return new URL(url).host;
  } catch (error) {
    console.warn('[popup] 无法解析 URL', error);
    return null;
  }
}

function isUrlSupported(url) {
  if (!url) return false;
  const lower = url.toLowerCase();
  if (lower.startsWith('chrome://') || lower.startsWith('edge://') || lower.startsWith('about:') || lower.startsWith('view-source:') || lower.startsWith('devtools://')) {
    return false;
  }
  if (lower.startsWith('chrome-extension://') || lower.startsWith('moz-extension://')) {
    return false;
  }
  if (lower.startsWith('chrome://new-tab-page') || lower.startsWith('chrome://extensions')) {
    return false;
  }
  if (lower.startsWith('file:')) {
    return false;
  }
  if (lower.startsWith('https://chrome.google.com/webstore')) {
    return false;
  }
  return true;
}

function isNoReceiverError(error) {
  if (!error || !error.message) return false;
  return error.message.includes(NO_RECEIVER_ERROR) || error.message.includes('The message port closed before a response was received.');
}

function isRestrictedError(error) {
  if (!error || !error.message) return false;
  const message = error.message;
  return message.includes('Cannot access contents of url') || message.includes('Cannot access a chrome:// URL');
}

function formatChromeError(error) {
  if (!error || !error.message) return null;
  if (error.message.includes('Cannot access contents of url')) {
    return '当前页面禁止注入脚本，无法修改背景。';
  }
  if (error.message.includes('The message port closed before a response was received')) {
    return '与页面通信失败，请重新打开此标签页后重试。';
  }
  if (error.message.includes('No tab with id')) {
    return '当前标签页已关闭，请重新聚焦后再试。';
  }
  return error.message;
}

function getActiveTab() {
  return new Promise((resolve, reject) => {
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (!tabs || !tabs.length) {
        reject(new Error('未找到活动标签页'));
        return;
      }
      resolve(tabs[0]);
    });
  });
}

function sendTabMessage(tabId, payload) {
  return new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, payload, response => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(response);
    });
  });
}

function executeContentScript(tabId) {
  return new Promise((resolve, reject) => {
    chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js']
    }, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve();
    });
  });
}

function storageGet(defaults) {
  return new Promise((resolve, reject) => {
    chrome.storage.sync.get(defaults, result => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(result);
    });
  });
}

function storageSet(values) {
  return new Promise((resolve, reject) => {
    chrome.storage.sync.set(values, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve();
    });
  });
}

function storageRemove(keys) {
  return new Promise((resolve, reject) => {
    chrome.storage.sync.remove(keys, () => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve();
    });
  });
}

function createSolidStyle(color, alpha = 1) {
  return normalizeStyle({ type: MODE_SOLID, color, alpha });
}

function createGradientStyle(start, end, direction = DEFAULT_DIRECTION, alpha = 1) {
  return normalizeStyle({
    type: MODE_GRADIENT,
    colors: [start, end],
    direction,
    alpha
  });
}

function normalizeStyle(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    return {
      type: MODE_SOLID,
      color: normalizeColor(raw) || DEFAULT_PRIMARY_COLOR,
      alpha: 1
    };
  }

  const mode = raw.type === MODE_GRADIENT ? MODE_GRADIENT : MODE_SOLID;
  const alpha = clamp(typeof raw.alpha === 'number' ? raw.alpha : 1, 0, 1);

  if (mode === MODE_SOLID) {
    const color = normalizeColor(raw.color || raw.colors?.[0] || DEFAULT_PRIMARY_COLOR) || DEFAULT_PRIMARY_COLOR;
    return { type: MODE_SOLID, color, alpha };
  }

  const colorsArray = Array.isArray(raw.colors) ? raw.colors : [raw.color, raw.secondaryColor];
  const primary = normalizeColor(colorsArray?.[0] || DEFAULT_PRIMARY_COLOR) || DEFAULT_PRIMARY_COLOR;
  const secondary = normalizeColor(colorsArray?.[1] || DEFAULT_SECONDARY_COLOR) || DEFAULT_SECONDARY_COLOR;
  const direction = normalizeDirection(raw.direction);

  return {
    type: MODE_GRADIENT,
    colors: [primary, secondary],
    direction,
    alpha
  };
}

function normalizeDirection(direction) {
  if (GRADIENT_DIRECTIONS.includes(direction)) {
    return direction;
  }
  return DEFAULT_DIRECTION;
}

function sanitizeStoredStyles(list) {
  if (!Array.isArray(list)) return [];
  return list
    .map(normalizeStyle)
    .filter(Boolean)
    .map(cloneStyle);
}

function sanitizeSiteStyleMap(map) {
  if (!map || typeof map !== 'object') return {};
  const sanitized = {};
  Object.entries(map).forEach(([host, value]) => {
    const normalized = normalizeStyle(value);
    if (normalized) {
      sanitized[host] = cloneStyle(normalized);
    }
  });
  return sanitized;
}

function styleToPreview(style) {
  if (!style) return '#ffffff';
  if (style.type === MODE_GRADIENT) {
    const start = withAlphaColor(style.colors[0], style.alpha);
    const end = withAlphaColor(style.colors[1], style.alpha);
    return `linear-gradient(${style.direction}, ${start}, ${end})`;
  }
  return withAlphaColor(style.color, style.alpha);
}

function styleToTypeLabel(style) {
  return style?.type === MODE_GRADIENT ? '渐变' : '纯色';
}

function styleToSubtitle(style) {
  if (!style) return '';
  const base = style.type === MODE_GRADIENT ? `${style.colors[0]} → ${style.colors[1]}` : style.color;
  const percent = Math.round(style.alpha * 100);
  if (percent === 100) return base;
  return `${base} · ${percent}%`;
}

function styleToKey(style) {
  if (!style) return '';
  const alpha = style.alpha !== undefined ? style.alpha.toFixed(3) : '1.000';
  if (style.type === MODE_GRADIENT) {
    return `gradient|${style.direction}|${style.colors[0]}|${style.colors[1]}|${alpha}`;
  }
  return `solid|${style.color}|${alpha}`;
}

function cloneStyle(style) {
  if (!style) return null;
  if (style.type === MODE_GRADIENT) {
    return {
      type: MODE_GRADIENT,
      colors: [...style.colors],
      direction: style.direction,
      alpha: style.alpha
    };
  }
  return { type: MODE_SOLID, color: style.color, alpha: style.alpha };
}

function areStyleListsEqual(listA = [], listB = []) {
  if (listA.length !== listB.length) {
    return false;
  }
  for (let index = 0; index < listA.length; index += 1) {
    if (styleToKey(listA[index]) !== styleToKey(listB[index])) {
      return false;
    }
  }
  return true;
}

function serializeStyle(style) {
  try {
    return JSON.stringify(style);
  } catch (error) {
    console.warn('[popup] 无法序列化样式', error);
    return '';
  }
}

function parseStyle(raw) {
  if (!raw) return null;
  try {
    return normalizeStyle(JSON.parse(raw));
  } catch (error) {
    console.warn('[popup] 无法解析样式', error);
    return null;
  }
}

function withAlphaColor(color, alpha) {
  const normalized = normalizeColor(color) || DEFAULT_PRIMARY_COLOR;
  if (alpha >= 0.999) {
    return normalized;
  }
  if (!isHexColor(normalized)) {
    return normalized;
  }
  const { r, g, b } = hexToRgb(normalized);
  return `rgba(${r}, ${g}, ${b}, ${roundAlpha(alpha)})`;
}

function formatStyleDescription(style) {
  const normalized = normalizeStyle(style);
  if (!normalized) return '自定义样式';
  const percent = Math.round(normalized.alpha * 100);
  if (normalized.type === MODE_SOLID) {
    return percent === 100
      ? `纯色 ${normalized.color}`
      : `纯色 ${normalized.color} · ${percent}% 不透明度`;
  }
  const direction = GRADIENT_DIRECTION_LABELS[normalized.direction] || normalized.direction;
  const base = `${normalized.colors[0]} → ${normalized.colors[1]}`;
  return percent === 100
    ? `渐变 ${base} (${direction})`
    : `渐变 ${base} (${direction}, ${percent}% 不透明度)`;
}

function normalizeColor(value) {
  if (!value) return '';
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return trimmed.toUpperCase();
}

function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9A-F]{6}$/.test(value);
}

function hexToRgb(hex) {
  const value = hex.replace('#', '');
  const bigint = parseInt(value, 16);
  return {
    r: (bigint >> 16) & 255,
    g: (bigint >> 8) & 255,
    b: bigint & 255
  };
}

function roundAlpha(alpha) {
  return Math.round(clamp(alpha, 0, 1) * 1000) / 1000;
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function handleKeyboardShortcut(event) {
  // 如果正在输入框中，不处理快捷键
  if (event.target.tagName === 'INPUT' || event.target.tagName === 'SELECT') {
    return;
  }

  // Escape 键重置背景
  if (event.key === 'Escape') {
    event.preventDefault();
    applyStyle(null, { quiet: false });
    return;
  }

  // 数字键 1-7 选择预设纯色
  const numKey = parseInt(event.key, 10);
  if (numKey >= 1 && numKey <= 7) {
    event.preventDefault();
    const preset = PRESET_STYLES[numKey - 1];
    if (preset) {
      applyStyle(preset.style);
    }
    return;
  }

  // 数字键 8-0 选择预设渐变 (8->极光, 9->落日, 0->海岸线)
  if (event.key === '8') {
    event.preventDefault();
    applyStyle(PRESET_STYLES[7].style); // 极光
    return;
  }
  if (event.key === '9') {
    event.preventDefault();
    applyStyle(PRESET_STYLES[8].style); // 落日
    return;
  }
  if (event.key === '0') {
    event.preventDefault();
    applyStyle(PRESET_STYLES[9].style); // 海岸线
    return;
  }
}
