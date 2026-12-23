import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import { useCachedQuery } from '../hooks/useCachedQuery'
import OrdersScreen from '../components/OrdersScreen'
import TodayGreetingHeader from '../components/TodayGreetingHeader'
import { fetchOrdersBoard } from '../lib/orderQueries'
import { BOARD_STALE_MS } from '../lib/ordersBoard'

// Orders (POST-SALES.md section 7). /orders is the one Orders screen, the same
// for every role with a deal to follow or a job in it (OrdersScreen; AppNav
// gives the title).
//
// The accountant's Today (`AccountantToday`, from Today.jsx) is a greeting bar,
// her alerts (mounted by the greeting bar) and one tile into Orders, where the
// work happens (owner's pick, 2026-12-23). The tile counts the deals still
// waiting for her "yes" from the same remembered read the Orders screen uses.
export function AccountantToday() {
  const { employee } = useAuth()
  useBrandV2Page()
  const query = useCachedQuery(['orders', 'board'], fetchOrdersBoard, { staleTime: BOARD_STALE_MS })
  const rows = useMemo(() => (query.result && !query.result.error ? query.result.data ?? [] : null), [query.result])
  const waiting = rows ? rows.filter((r) => !r.booking_recorded_at).length : null

  return (
    <div className="vip-wide vip-t2 vip-e2 vip-or">
      <TodayGreetingHeader employee={employee} />
      <Link to="/orders" className="vip-tile" style={{ textDecoration: 'none' }}>
        <div>
          <div className="vip-tile-label">Orders</div>
          <div className="vip-tile-desc">
            {waiting == null
              ? 'Every deal after it is won'
              : waiting === 0
                ? 'Nothing waiting for the booking amount'
                : `${waiting} waiting for the booking amount`}
          </div>
        </div>
        <div className="vip-tile-chevron" aria-hidden="true">›</div>
      </Link>
    </div>
  )
}

function Orders() {
  useBrandV2Page()
  return <OrdersScreen />
}

export default Orders
