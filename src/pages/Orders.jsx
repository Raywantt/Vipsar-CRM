import { useAuth } from '../contexts/AuthContext'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import OrdersBoard from '../components/OrdersBoard'
import TodayGreetingHeader from '../components/TodayGreetingHeader'

// Orders — post-sales Step 1 (POST-SALES.md §4). Two mounts of the one
// OrdersBoard:
// - the accountant's Today (`AccountantToday`, from Today.jsx), with the
//   greeting bar every Today screen has;
// - the owner's /orders page (`Orders`, owner's pick 2026-12-21: a side-rail
//   link and a phone Dashboard tile, like the RFQ Desk), to cover for her and
//   to correct a token. AppNav gives it its title.
export function AccountantToday() {
  const { employee } = useAuth()
  useBrandV2Page()
  return (
    <div className="vip-wide vip-t2 vip-e2 vip-or">
      <TodayGreetingHeader employee={employee} />
      <OrdersBoard viewer={employee} />
    </div>
  )
}

function Orders() {
  const { employee } = useAuth()
  useBrandV2Page()
  return (
    <div className="vip-wide vip-t2 vip-e2 vip-or">
      <OrdersBoard viewer={employee} />
    </div>
  )
}

export default Orders
