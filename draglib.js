(function (global) {
  'use strict';

  const claimedPointers = new Set();
  const registry = new Map(); // element -> instance

  function getScopeBounds(scope) {
    if (!scope || scope === 'window') {
      return {
        left: 0,
        top: 0,
        right: document.documentElement.clientWidth,
        bottom: document.documentElement.clientHeight,
      };
    }

    const container =
      typeof scope === 'string' ? document.querySelector(scope) : scope;
    if (!container) return null;

    const rect = container.getBoundingClientRect();
    const cs = getComputedStyle(container);
    const borderLeft = parseFloat(cs.borderLeftWidth) || 0;
    const borderTop = parseFloat(cs.borderTopWidth) || 0;
    const borderRight = parseFloat(cs.borderRightWidth) || 0;
    const borderBottom = parseFloat(cs.borderBottomWidth) || 0;

    return {
      left: rect.left + borderLeft,
      top: rect.top + borderTop,
      right: rect.right - borderRight,
      bottom: rect.bottom - borderBottom,
    };
  }

  function clamp(value, min, max) {
    if (min > max) return (min + max) / 2;
    return Math.min(Math.max(value, min), max);
  }

  function hasActiveDraggableDescendant(parentEl, eventTarget) {
    if (!eventTarget || eventTarget === parentEl) return false;
    for (const [el, inst] of registry.entries()) {
      if (el !== parentEl && parentEl.contains(el) && inst.isDragging()) {
        if (el === eventTarget || el.contains(eventTarget)) {
          return true;
        }
      }
    }
    return false;
  }

  function attachDraggable(el, scope) {
    if (!el) return null;

    // Prevent duplicate listeners if re-initialized on the same element
    if (registry.has(el)) {
      registry.get(el).destroy();
    }

    const prevTouchAction = el.style.touchAction;
    const prevUserSelect = el.style.userSelect;
    const prevTransform = el.style.transform;

    const state = {
      x: 0,
      y: 0,
      startX: 0,
      startY: 0,
      originX: 0,
      originY: 0,
      minX: -Infinity,
      maxX: Infinity,
      minY: -Infinity,
      maxY: Infinity,
      dragging: false,
      pointerId: null,
    };

    el.style.touchAction = 'none';
    el.style.userSelect = 'none';

    function applyTransform() {
      el.style.transform = `translate3d(${state.x}px, ${state.y}px, 0)`;
    }

    function computeBounds() {
      const scopeBounds = getScopeBounds(scope);
      if (!scopeBounds) {
        state.minX = -Infinity;
        state.maxX = Infinity;
        state.minY = -Infinity;
        state.maxY = Infinity;
        return;
      }

      const elRect = el.getBoundingClientRect();
      state.minX = state.originX + (scopeBounds.left - elRect.left);
      state.maxX = state.originX + (scopeBounds.right - elRect.right);
      state.minY = state.originY + (scopeBounds.top - elRect.top);
      state.maxY = state.originY + (scopeBounds.bottom - elRect.bottom);
    }

    function onPointerDown(e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (claimedPointers.has(e.pointerId)) return;
      if (hasActiveDraggableDescendant(el, e.target)) return;

      claimedPointers.add(e.pointerId);

      state.dragging = true;
      state.pointerId = e.pointerId;
      state.startX = e.clientX;
      state.startY = e.clientY;
      state.originX = state.x;
      state.originY = state.y;

      computeBounds();

      try {
        el.setPointerCapture(e.pointerId);
      } catch (_) {
        // Ignore if synthetic/non-capturable pointer event
      }

      el.dataset.dragging = 'true';
      e.preventDefault();
    }

    function onPointerMove(e) {
      if (!state.dragging || e.pointerId !== state.pointerId) return;

      const rawX = state.originX + (e.clientX - state.startX);
      const rawY = state.originY + (e.clientY - state.startY);

      state.x = clamp(rawX, state.minX, state.maxX);
      state.y = clamp(rawY, state.minY, state.maxY);
      applyTransform();
    }

    function endDrag(e) {
      if (!state.dragging) return;
      if (e && e.pointerId !== undefined && e.pointerId !== state.pointerId) {
        return;
      }

      const pid = state.pointerId;
      state.dragging = false;
      delete el.dataset.dragging;

      if (pid !== null) {
        claimedPointers.delete(pid);
        try {
          if (el.hasPointerCapture(pid)) {
            el.releasePointerCapture(pid);
          }
        } catch (_) {
          // Ignore if already released
        }
      }
      state.pointerId = null;
    }

    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
    el.addEventListener('lostpointercapture', endDrag);

    const instance = {
      el,
      isDragging() {
        return state.dragging;
      },
      refresh() {
        if (state.dragging) computeBounds();
      },
      reset() {
        state.x = 0;
        state.y = 0;
        applyTransform();
      },
      destroy() {
        endDrag();
        el.removeEventListener('pointerdown', onPointerDown);
        el.removeEventListener('pointermove', onPointerMove);
        el.removeEventListener('pointerup', endDrag);
        el.removeEventListener('pointercancel', endDrag);
        el.removeEventListener('lostpointercapture', endDrag);
        el.style.touchAction = prevTouchAction;
        el.style.userSelect = prevUserSelect;
        el.style.transform = prevTransform;
        registry.delete(el);
      },
    };

    registry.set(el, instance);
    return instance;
  }

  function init(configs = []) {
    const instances = [];

    for (const cfg of configs) {
      if (!cfg || !cfg.div) continue;
      const targets = document.querySelectorAll(cfg.div);
      targets.forEach((el) => {
        const inst = attachDraggable(el, cfg.scope ?? 'window');
        if (inst) instances.push(inst);
      });
    }

    return {
      instances,
      destroy() {
        instances.forEach((inst) => inst.destroy());
      },
    };
  }

  global.DragBlocks = {
    init,
    attach: attachDraggable,
  };

  function autoInit() {
    if (Array.isArray(global.draggable)) {
      init(global.draggable);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', autoInit, { once: true });
  } else {
    autoInit();
  }
})(typeof window !== 'undefined' ? window : globalThis);