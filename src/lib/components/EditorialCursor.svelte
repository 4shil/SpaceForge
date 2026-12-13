<script lang="ts">
  import { onMount } from 'svelte';

  let {
    hidden = false,
    baseSize = 72,
    headlineSize = 228,
  }: {
    hidden?: boolean;
    baseSize?: number;
    headlineSize?: number;
  } = $props();

  let enabled = $state(false);
  let visible = $state(false);
  let reducedMotion = $state(false);

  // Main cursor state (morphs to circle or wrapped button rect)
  let cx = $state(0);
  let cy = $state(0);
  let cw = $state(0);
  let ch = $state(0);
  let cr = $state(0);

  // Trailing droplet state for liquid gooey bridge
  let tx = $state(0);
  let ty = $state(0);
  let ts = $state(0);

  onMount(() => {
    const finePointer = window.matchMedia('(pointer: fine)');
    if (!finePointer.matches) return;
    enabled = true;
    reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let pointerX = window.innerWidth * 0.3;
    let pointerY = window.innerHeight * 0.44;
    let targetX = pointerX;
    let targetY = pointerY;
    let targetW = baseSize;
    let targetH = baseSize;
    let targetR = baseSize / 2;
    let targetTrailSize = baseSize * 0.65;

    let curX = targetX;
    let curY = targetY;
    let curW = targetW;
    let curH = targetH;
    let curR = targetR;
    let trailX = targetX;
    let trailY = targetY;
    let trailS = targetTrailSize;
    let rafId = 0;

    const updateTargetFromElement = (el: Element | null) => {
      const btn = el?.closest('button, a[href], [role="button"]') as HTMLElement | null;
      if (btn && !btn.hasAttribute('disabled')) {
        const rect = btn.getBoundingClientRect();
        const padX = 16;
        const padY = 12;
        const computedRadius = parseFloat(getComputedStyle(btn).borderRadius || '0');
        const centerX = rect.left + rect.width / 2;
        const centerY = rect.top + rect.height / 2;

        // Subtle magnetic pull toward pointer inside the button
        targetX = centerX + (pointerX - centerX) * 0.14;
        targetY = centerY + (pointerY - centerY) * 0.14;
        targetW = rect.width + padX;
        targetH = rect.height + padY;
        targetR = computedRadius > 0 ? Math.min(targetH / 2, computedRadius + 6) : 14;
        targetTrailSize = Math.min(targetW, targetH) * 0.72;
        return;
      }

      const headline = el?.closest('[data-cursor="headline"]');
      if (headline) {
        targetX = pointerX;
        targetY = pointerY;
        targetW = headlineSize;
        targetH = headlineSize;
        targetR = headlineSize / 2;
        targetTrailSize = headlineSize * 0.62;
        return;
      }

      targetX = pointerX;
      targetY = pointerY;
      targetW = baseSize;
      targetH = baseSize;
      targetR = baseSize / 2;
      targetTrailSize = baseSize * 0.68;
    };

    const tick = () => {
      const ease = reducedMotion ? 1 : 0.22;
      const shapeEase = reducedMotion ? 1 : 0.18;
      const trailEase = reducedMotion ? 1 : 0.11;

      curX += (targetX - curX) * ease;
      curY += (targetY - curY) * ease;
      curW += (targetW - curW) * shapeEase;
      curH += (targetH - curH) * shapeEase;
      curR += (targetR - curR) * shapeEase;

      trailX += (curX - trailX) * trailEase;
      trailY += (curY - trailY) * trailEase;
      trailS += (targetTrailSize - trailS) * trailEase;

      cx = curX;
      cy = curY;
      cw = curW;
      ch = curH;
      cr = curR;
      tx = trailX;
      ty = trailY;
      ts = trailS;

      const settled =
        Math.abs(targetX - curX) < 0.2 &&
        Math.abs(targetY - curY) < 0.2 &&
        Math.abs(targetW - curW) < 0.2 &&
        Math.abs(targetH - curH) < 0.2 &&
        Math.abs(curX - trailX) < 0.2 &&
        Math.abs(curY - trailY) < 0.2;

      if (!settled) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = 0;
      }
    };

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      pointerX = event.clientX;
      pointerY = event.clientY;
      const under = document.elementFromPoint(pointerX, pointerY);
      updateTargetFromElement(under);

      if (!visible) {
        curX = targetX;
        curY = targetY;
        curW = targetW;
        curH = targetH;
        curR = targetR;
        trailX = curX;
        trailY = curY;
        trailS = targetTrailSize;
        cx = curX;
        cy = curY;
        cw = curW;
        ch = curH;
        cr = curR;
        tx = trailX;
        ty = trailY;
        ts = trailS;
        visible = true;
      }
      if (!rafId) rafId = requestAnimationFrame(tick);
    };

    const onLeave = () => { visible = false; };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      if (rafId) cancelAnimationFrame(rafId);
    };
  });
</script>

{#if enabled}
  <svg aria-hidden="true" class="pointer-events-none fixed h-0 w-0 overflow-hidden">
    <defs>
      <filter id="editorial-cursor-goo">
        <feGaussianBlur in="SourceGraphic" stdDeviation="8" result="blur" />
        <feColorMatrix
          in="blur"
          mode="matrix"
          values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"
          result="goo"
        />
        <feComposite in="SourceGraphic" in2="goo" operator="atop" />
      </filter>
    </defs>
  </svg>
{/if}

{#if enabled && visible && !hidden}
  <div
    aria-hidden="true"
    class="pointer-events-none fixed inset-0 z-[70] mix-blend-difference"
    style={reducedMotion ? '' : 'filter: url(#editorial-cursor-goo);'}
  >
    <!-- Trailing gooey droplet -->
    {#if !reducedMotion}
      <div
        class="fixed left-0 top-0 rounded-full bg-white will-change-transform"
        style={`width: ${ts}px; height: ${ts}px; transform: translate3d(${tx - ts / 2}px, ${ty - ts / 2}px, 0);`}
      ></div>
    {/if}
    <!-- Primary morphing cursor -->
    <div
      class="fixed left-0 top-0 bg-white will-change-transform"
      style={`width: ${cw}px; height: ${ch}px; border-radius: ${cr}px; transform: translate3d(${cx - cw / 2}px, ${cy - ch / 2}px, 0);`}
    ></div>
  </div>
{/if}
