import { useMemo } from 'react'
import L from 'leaflet'
import { MapContainer, Marker, TileLayer } from 'react-leaflet'
import { ExternalLink, MapPin } from 'lucide-react'
import type { GeoPoint } from '../../lib/utils'

interface LocationMapProps {
  point: GeoPoint
  label?: string
  interactive?: boolean
}

export function LocationMap({ point, label, interactive = false }: LocationMapProps) {
  const pinIcon = useMemo(
    () =>
      L.divIcon({
        className: '',
        html: '<div style="width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:linear-gradient(135deg,#7C3AED,#9333EA);border:2px solid white;box-shadow:0 3px 10px rgba(0,0,0,.4)"><div style="width:8px;height:8px;border-radius:50%;background:white"></div></div>',
        iconSize: [28, 28],
        iconAnchor: [14, 28],
      }),
    [],
  )

  const osmUrl = `https://www.openstreetmap.org/?mlat=${point.lat}&mlon=${point.lng}#map=16/${point.lat}/${point.lng}`

  return (
    <div className="w-64 max-w-full overflow-hidden rounded-xl border border-theme sm:w-72">
      <MapContainer
        center={[point.lat, point.lng]}
        zoom={15}
        scrollWheelZoom={interactive}
        dragging={interactive}
        doubleClickZoom={interactive}
        zoomControl={interactive}
        className="h-40 w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Marker position={[point.lat, point.lng]} icon={pinIcon} />
      </MapContainer>
      <div className="flex items-center justify-between gap-2 bg-[var(--surface-2)] px-3 py-2 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 text-main">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-violet-400" />
          <span className="truncate">{label || 'Live location'}</span>
        </span>
        <a
          href={osmUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex shrink-0 items-center gap-1 font-semibold text-violet-400 hover:text-violet-300"
        >
          Open <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  )
}
