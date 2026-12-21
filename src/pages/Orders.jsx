import { useAuth } from '../contexts/AuthContext'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import OrdersBoard from '../components/OrdersBoard'
import OrderStages from '../components/OrderStages'
import { canHandleOrders } from '../lib/roles'
import TodayGreetingHeader from '../components/TodayGreetingHeader'

// Orders — post-sales Step 1 (POST-SALES.md §4). Two mounts of the one
// OrdersBoard:
// - the accountant's Today (`AccountantToday`, from Today.jsx), with the
//   greeting bar every Today screen has;
// - /orders for the owner and the sales coordinators is OrderStages instead:
//   the former Won orders screen, unchanged (owner's ruling, 2026-12-21: one
//   Orders screen). AppNav gives the title.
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
  if (canHandleOrders(employee?.role)) {
    return (
      <OrderStages />
    )
  }
  return (
    <div className="vip-wide vip-t2 vip-e2 vip-or">
      <OrdersBoard viewer={employee} />
    </div>
  )
}

export default Orders
