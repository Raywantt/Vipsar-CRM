import { useAuth } from '../contexts/AuthContext'
import { useBrandV2Page } from '../hooks/useBrandV2Page'
import OrdersBoard from '../components/OrdersBoard'
import OrdersScreen from '../components/OrdersScreen'
import TodayGreetingHeader from '../components/TodayGreetingHeader'

// Orders (POST-SALES.md section 7). /orders is the one Orders screen, the same
// for every role with a deal to follow or a job in it (OrdersScreen; AppNav
// gives the title). The accountant's Today (`AccountantToday`, from Today.jsx)
// is still her old list until the old screens are folded in and removed (P29),
// once the new one has been checked for every role.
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
  useBrandV2Page()
  return <OrdersScreen />
}

export default Orders
