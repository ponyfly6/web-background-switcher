const STYLE_ELEMENT_ID = 'web-background-switcher-style';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) {
    return;
  }

  switch (message.type) {
    case 'PING':
      sendResponse({ ok: true });
      return;
    case 'APPLY_STYLE': {
      const style = normalizeStyle(message.style);
      if (!style) {
        sendResponse({ ok: false, error: 'INVALID_STYLE' });
        return;
      }
      applyStyle(style);
      sendResponse({ ok: true, style });
      return;
    }
    case 'RESET_STYLE':
      resetStyle();
      sendResponse({ ok: true });
      return;
    default:
      break;
  }
});

function applyStyle(style) {
  const cssRule = buildCssRule(style);
  const existing = document.getElementById(STYLE_ELEMENT_ID);
  if (existing) {
    existing.textContent = cssRule;
    return;
  }

  const element = document.createElement('style');
  element.id = STYLE_ELEMENT_ID;
  element.textContent = cssRule;
  element.setAttribute('data-origin', 'web-background-switcher');
  (document.head || document.documentElement).appendChild(element);
}

function resetStyle() {
  const existing = document.getElementById(STYLE_ELEMENT_ID);
  if (existing) {
    existing.remove();
  }
}

function buildCssRule(style) {
  if (!style) {
    return '';
  }
  const value = style.type === 'gradient'
    ? createGradient(style)
    : createSolid(style);
  return `html, body { background: ${value} !important; }`;
}

function createSolid(style) {
  return withAlpha(style.color, style.alpha);
}

function createGradient(style) {
  const [start, end] = style.colors;
  const direction = style.direction || 'to bottom';
  const startColor = withAlpha(start, style.alpha);
  const endColor = withAlpha(end, style.alpha);
  return `linear-gradient(${direction}, ${startColor}, ${endColor})`;
}

function withAlpha(color, alpha) {
  const normalized = normalizeColor(color) || '#FFFFFF';
  const clamped = clamp(typeof alpha === 'number' ? alpha : 1, 0, 1);
  if (clamped >= 0.999 || !isHexColor(normalized)) {
    return normalized;
  }
  const { r, g, b } = hexToRgb(normalized);
  const rounded = Math.round(clamped * 1000) / 1000;
  return `rgba(${r}, ${g}, ${b}, ${rounded})`;
}

function normalizeStyle(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    return {
      type: 'solid',
      color: normalizeColor(raw) || '#FFFFFF',
      alpha: 1
    };
  }

  const type = raw.type === 'gradient' ? 'gradient' : 'solid';
  const alpha = clamp(typeof raw.alpha === 'number' ? raw.alpha : 1, 0, 1);

  if (type === 'solid') {
    return {
      type: 'solid',
      color: normalizeColor(raw.color || raw.colors?.[0] || '#FFFFFF') || '#FFFFFF',
      alpha
    };
  }

  const colorsArray = Array.isArray(raw.colors) ? raw.colors : [raw.color, raw.secondaryColor];
  const primary = normalizeColor(colorsArray?.[0] || '#FFFFFF') || '#FFFFFF';
  const secondary = normalizeColor(colorsArray?.[1] || primary) || primary;
  const direction = normalizeDirection(raw.direction);

  return {
    type: 'gradient',
    colors: [primary, secondary],
    direction,
    alpha
  };
}

function normalizeDirection(direction) {
  const allowed = ['to bottom', 'to right', '135deg', '45deg'];
  return allowed.includes(direction) ? direction : 'to bottom';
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

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}
