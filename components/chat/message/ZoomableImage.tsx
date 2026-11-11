"use client";

import { useCallback, useEffect, useRef } from 'react';
import { cn } from '@/lib/utils';

interface ZoomableImageProps {
  src: string;
  alt: string;
  zoom: number;
  rotation: number;
  onZoomChange: (zoom: number) => void;
  isLoaded: boolean;
  onLoad: () => void;
  onError?: () => void;
  className?: string;
}

export const MIN_ZOOM = 1;
export const MAX_ZOOM = 4;

interface Point {
  x: number;
  y: number;
}

/**
 * The image stage inside the viewer.
 *
 * Zoom is anchored to the pointer, so the corner a reader aimed at is the
 * corner that grows, and once zoomed the picture can be dragged anywhere
 * inside the stage. Pan moves the frame through its own style rather than
 * through React, so a drag costs one transform per frame and no render.
 */
export function ZoomableImage({
  src,
  alt,
  zoom,
  rotation,
  onZoomChange,
  isLoaded,
  onLoad,
  onError,
  className,
}: ZoomableImageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const offsetRef = useRef<Point>({ x: 0, y: 0 });
  const zoomRef = useRef(zoom);
  const rotationRef = useRef(rotation);
  const paintHandle = useRef<number | null>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; from: Point } | null>(null);
  const notifyHandle = useRef<number | null>(null);
  const pendingZoom = useRef(zoom);

  const paint = useCallback((nextZoom: number) => {
    const node = frameRef.current;
    if (!node) return;
    node.style.transform = `translate3d(${offsetRef.current.x}px, ${offsetRef.current.y}px, 0) scale(${nextZoom})`;
  }, []);

  const schedulePaint = useCallback((nextZoom: number) => {
    if (paintHandle.current !== null) return;
    paintHandle.current = requestAnimationFrame(() => {
      paintHandle.current = null;
      paint(nextZoom);
    });
  }, [paint]);

  /** Keeps the picture from being dragged out of the stage it is centred in. */
  const clamp = useCallback((target: Point, nextZoom: number): Point => {
    const stage = stageRef.current;
    const image = imageRef.current;
    if (!stage || !image) return target;
    const stageWidth = stage.clientWidth;
    const stageHeight = stage.clientHeight;
    const quarterTurn = rotationRef.current % 180 !== 0;
    const layoutWidth = quarterTurn ? image.clientHeight : image.clientWidth;
    const layoutHeight = quarterTurn ? image.clientWidth : image.clientHeight;
    const maxX = Math.max(0, (layoutWidth * nextZoom - stageWidth) / 2);
    const maxY = Math.max(0, (layoutHeight * nextZoom - stageHeight) / 2);
    return {
      x: Math.min(maxX, Math.max(-maxX, target.x)),
      y: Math.min(maxY, Math.max(-maxY, target.y)),
    };
  }, []);

  /** Zoom about a point: the pixel under it stays where it is. */
  const zoomAt = useCallback((nextZoom: number, point: Point) => {
    const stage = stageRef.current;
    if (!stage) return;
    const box = stage.getBoundingClientRect();
    const centerX = box.left + box.width / 2;
    const centerY = box.top + box.height / 2;
    const ratio = nextZoom / zoomRef.current;
    offsetRef.current = clamp({
      x: point.x - centerX - (point.x - centerX - offsetRef.current.x) * ratio,
      y: point.y - centerY - (point.y - centerY - offsetRef.current.y) * ratio,
    }, nextZoom);
    zoomRef.current = nextZoom;
    paint(nextZoom);
    // A wheel delivers many events per frame; the label only needs one.
    pendingZoom.current = nextZoom;
    if (notifyHandle.current === null) {
      notifyHandle.current = requestAnimationFrame(() => {
        notifyHandle.current = null;
        onZoomChange(pendingZoom.current);
      });
    }
  }, [clamp, onZoomChange, paint]);

  useEffect(() => {
    zoomRef.current = zoom;
    rotationRef.current = rotation;
    // Button zooms step; a wheel gesture is continuous and must not ease.
    if (frameRef.current) frameRef.current.style.transition = 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)';
    if (zoom <= MIN_ZOOM) {
      offsetRef.current = { x: 0, y: 0 };
    } else {
      offsetRef.current = clamp(offsetRef.current, zoom);
    }
    paint(zoom);
  }, [clamp, paint, rotation, zoom]);

  useEffect(() => () => {
    if (paintHandle.current !== null) cancelAnimationFrame(paintHandle.current);
    if (notifyHandle.current !== null) cancelAnimationFrame(notifyHandle.current);
  }, []);

  const isZoomed = zoom > MIN_ZOOM;

  const handleWheel = useCallback((event: WheelEvent) => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      if (frameRef.current) frameRef.current.style.transition = 'none';
      const factor = Math.exp(-event.deltaY * 0.002);
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomRef.current * factor));
      if (next !== zoomRef.current) zoomAt(next, { x: event.clientX, y: event.clientY });
      return;
    }
    if (zoomRef.current <= MIN_ZOOM) return;
    event.preventDefault();
    offsetRef.current = clamp({
      x: offsetRef.current.x - event.deltaX,
      y: offsetRef.current.y - event.deltaY,
    }, zoomRef.current);
    schedulePaint(zoomRef.current);
  }, [clamp, schedulePaint, zoomAt]);

  // React registers wheel listeners as passive, so a native one is the only way
  // to keep the page from scrolling underneath a pinch or ctrl+wheel zoom.
  useEffect(() => {
    const node = stageRef.current;
    if (!node) return undefined;
    node.addEventListener('wheel', handleWheel, { passive: false });
    return () => node.removeEventListener('wheel', handleWheel);
  }, [handleWheel]);

  return (
    <div
      ref={stageRef}
      className={cn('relative flex touch-none select-none items-center justify-center overflow-hidden', className)}
      onDoubleClick={(event) => {
        zoomAt(zoomRef.current > MIN_ZOOM ? MIN_ZOOM : 2, { x: event.clientX, y: event.clientY });
      }}
      onPointerDown={(event) => {
        if (!isZoomed || event.button !== 0) return;
        if (frameRef.current) frameRef.current.style.transition = 'none';
        dragRef.current = {
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          from: { ...offsetRef.current },
        };
        event.currentTarget.setPointerCapture(event.pointerId);
        event.currentTarget.style.cursor = 'grabbing';
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        offsetRef.current = clamp({
          x: drag.from.x + (event.clientX - drag.startX),
          y: drag.from.y + (event.clientY - drag.startY),
        }, zoomRef.current);
        schedulePaint(zoomRef.current);
      }}
      onPointerUp={(event) => {
        if (dragRef.current?.pointerId !== event.pointerId) return;
        dragRef.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
        event.currentTarget.style.cursor = isZoomed ? 'grab' : 'default';
      }}
      style={{ cursor: isZoomed ? 'grab' : 'default' }}
    >
      <div ref={frameRef} className="flex items-center justify-center" style={{ transformOrigin: 'center' }}>
        <img
          ref={imageRef}
          src={src}
          alt={alt}
          draggable={false}
          decoding="async"
          onLoad={onLoad}
          onError={onError}
          style={{ transform: `rotate(${rotation}deg)` }}
          className={cn(
            'max-h-full max-w-full select-none object-contain',
            isLoaded ? 'opacity-100' : 'opacity-0',
          )}
        />
      </div>
    </div>
  );
}
