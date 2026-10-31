"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

const MIN_THUMB_PX = 28;
const SCROLL_EPSILON_PX = 1;

/**
 * The table's scroll surface is wider than the table itself so a wide table can
 * travel the full width of the chat canvas, which makes the native scrollbar
 * span that empty travel too. This bar replaces it: it is pinned to the table's
 * own box, so it only ever sits under rows, and it is the same width the table
 * occupies rather than the width the surface can reach.
 */
export function TableScrollbar({
  scrollRef,
  insetStart,
  insetEnd,
}: {
  scrollRef: RefObject<HTMLDivElement | null>;
  insetStart: string;
  insetEnd: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState({ visible: false, width: 0, offset: 0 });

  const measure = useCallback(() => {
    const surface = scrollRef.current;
    const track = trackRef.current;
    if (!surface || !track) return;

    const trackWidth = track.clientWidth;
    const maxScroll = surface.scrollWidth - surface.clientWidth;
    if (maxScroll <= SCROLL_EPSILON_PX || trackWidth <= 0) {
      setThumb(previous => (previous.visible ? { visible: false, width: 0, offset: 0 } : previous));
      return;
    }

    const width = Math.min(trackWidth, Math.max(MIN_THUMB_PX, (surface.clientWidth / surface.scrollWidth) * trackWidth));
    const offset = (surface.scrollLeft / maxScroll) * (trackWidth - width);
    setThumb(previous =>
      Math.abs(previous.width - width) < 0.5 && Math.abs(previous.offset - offset) < 0.5 && previous.visible
        ? previous
        : { visible: true, width, offset },
    );
  }, [scrollRef]);

  useEffect(() => {
    const surface = scrollRef.current;
    if (!surface) return;

    measure();
    surface.addEventListener('scroll', measure, { passive: true });

    const observer = new ResizeObserver(measure);
    observer.observe(surface);
    for (const child of Array.from(surface.children)) observer.observe(child);

    return () => {
      surface.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, [measure, scrollRef]);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const surface = scrollRef.current;
      const track = trackRef.current;
      if (!surface || !track || event.button !== 0) return;

      event.preventDefault();
      const thumbElement = event.currentTarget;
      const trackWidth = track.clientWidth;
      const startX = event.clientX;
      const startScroll = surface.scrollLeft;
      const pixelsPerTrackPixel = surface.scrollWidth / trackWidth;

      thumbElement.setPointerCapture(event.pointerId);
      const handleMove = (moveEvent: PointerEvent) => {
        surface.scrollLeft = startScroll + (moveEvent.clientX - startX) * pixelsPerTrackPixel;
      };
      const handleEnd = () => {
        thumbElement.releasePointerCapture(event.pointerId);
        thumbElement.removeEventListener('pointermove', handleMove);
        thumbElement.removeEventListener('pointerup', handleEnd);
        thumbElement.removeEventListener('pointercancel', handleEnd);
      };

      thumbElement.addEventListener('pointermove', handleMove);
      thumbElement.addEventListener('pointerup', handleEnd);
      thumbElement.addEventListener('pointercancel', handleEnd);
    },
    [scrollRef],
  );

  return (
    <div
      ref={trackRef}
      className="table-scrollbar"
      style={{ left: insetStart, right: insetEnd }}
      aria-hidden="true"
      data-visible={thumb.visible ? 'true' : 'false'}
    >
      <div
        className="table-scrollbar-thumb"
        style={{
          width: thumb.width,
          transform: `translateX(${thumb.offset}px)`,
          visibility: thumb.visible ? 'visible' : 'hidden',
        }}
        onPointerDown={handlePointerDown}
      />
    </div>
  );
}
