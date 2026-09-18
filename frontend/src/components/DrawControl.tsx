import { useEffect, useRef } from 'react';
import { useControl } from 'react-map-gl/mapbox';
import MapboxDraw from '@mapbox/mapbox-gl-draw';
import '@mapbox/mapbox-gl-draw/dist/mapbox-gl-draw.css';

export interface DrawnPolygon {
  coordinates: number[][][];
}

interface DrawControlProps {
  onCreate: (polygon: DrawnPolygon) => void;
  onDelete: () => void;
}

interface DrawMap {
  on: (event: string, handler: (e: unknown) => void) => void;
  off: (event: string, handler: (e: unknown) => void) => void;
}

interface DrawCreateEvent {
  features?: Array<{ geometry?: { coordinates?: unknown } }>;
}

/**
 * Polygon-only draw control. Mounted only while drawing so it never
 * hijacks map clicks otherwise. Not unit-tested (needs a live map);
 * covered indirectly through the draft form + save flow.
 */
export default function DrawControl({ onCreate, onDelete }: DrawControlProps) {
  const handlers = useRef({ onCreate, onDelete });
  useEffect(() => {
    handlers.current = { onCreate, onDelete };
  });
  const cleanup = useRef<(() => void) | null>(null);

  useControl<MapboxDraw>(
    () =>
      new MapboxDraw({
        displayControlsDefault: false,
        controls: { polygon: true, trash: true },
        defaultMode: 'draw_polygon',
      }),
    ({ map }) => {
      const drawMap = map as unknown as DrawMap;
      const handleCreate = (e: unknown) => {
        const coords = (e as DrawCreateEvent).features?.[0]?.geometry
          ?.coordinates;
        if (Array.isArray(coords)) {
          handlers.current.onCreate({
            coordinates: coords as number[][][],
          });
        }
      };
      const handleDelete = () => handlers.current.onDelete();
      drawMap.on('draw.create', handleCreate);
      drawMap.on('draw.delete', handleDelete);
      cleanup.current = () => {
        drawMap.off('draw.create', handleCreate);
        drawMap.off('draw.delete', handleDelete);
      };
    },
    () => {
      cleanup.current?.();
      cleanup.current = null;
    }
  );

  return null;
}
