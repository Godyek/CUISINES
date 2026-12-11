import { useEffect, useMemo, useState } from 'react'
import './App.css'

const API = '/Cuisines-web/api'

const money = (value) => `UGX ${Number(value).toLocaleString()}`

function App() {
  const [restaurants, setRestaurants] = useState([])
  const [selected, setSelected] = useState(null)
  const [menu, setMenu] = useState([])
  const [focusedDishId, setFocusedDishId] = useState(null)
  const [dishResults, setDishResults] = useState([])
  const [searchSubmitted, setSearchSubmitted] = useState(false)
  const [searchLoading, setSearchLoading] = useState(false)
  const [cart, setCart] = useState([])
  const [search, setSearch] = useState('')
  const [cuisine, setCuisine] = useState('All')
  const [cartOpen, setCartOpen] = useState(false)
  const [ordersOpen, setOrdersOpen] = useState(false)
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [orderType, setOrderType] = useState('delivery')
  const [payment, setPayment] = useState('mobile_money')
  const [mobileProvider, setMobileProvider] = useState('mtn')
  const [mobileNumber, setMobileNumber] = useState('')
  const [mobilePin, setMobilePin] = useState('')
  const [paymentPromptOpen, setPaymentPromptOpen] = useState(false)
  const [paymentError, setPaymentError] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('Gulu')
  const [instructions, setInstructions] = useState('')
  const [dashboardOrders, setDashboardOrders] = useState([])
  const [users, setUsers] = useState([])
  const [analytics, setAnalytics] = useState(null)
  const [favoriteIds, setFavoriteIds] = useState([])
  const [customOption, setCustomOption] = useState('Regular')
  const [scheduled, setScheduled] = useState(false)
  const [ratingFilter, setRatingFilter] = useState('All')
  const [sortBy, setSortBy] = useState('Recommended')
  const [account, setAccount] = useState(() => {
    try {
      const saved = localStorage.getItem('cuisines-account')
      if (!saved) return null
      const savedAccount = JSON.parse(saved)
      if (savedAccount?.role === 'staff') {
        const migratedAccount = { ...savedAccount, role: 'owner' }
        localStorage.setItem('cuisines-account', JSON.stringify(migratedAccount))
        return migratedAccount
      }
      return savedAccount
    } catch {
      localStorage.removeItem('cuisines-account')
      return null
    }
  })
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordLoading, setPasswordLoading] = useState(false)
  const [passwordError, setPasswordError] = useState('')
  const [passwordMessage, setPasswordMessage] = useState('')
  const [roleView, setRoleView] = useState(() => {
    if (account?.role === 'owner') return 'owner'
    if (account?.role === 'admin') return 'admin'
    if (account?.role === 'rider') return 'rider'
    return 'customer'
  })
  const [authMode, setAuthMode] = useState('login')
  const [authName, setAuthName] = useState('')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authRole, setAuthRole] = useState('customer')
  const [authPhone, setAuthPhone] = useState('')
  const [authLoading, setAuthLoading] = useState(false)
  const [authError, setAuthError] = useState('')
  const [authSuccess, setAuthSuccess] = useState('')
  const [authPrompt, setAuthPrompt] = useState('')
  const [authPage, setAuthPage] = useState(() => window.location.hash === '#/login')
  const [authOpen, setAuthOpen] = useState(() => window.location.hash === '#/login')
  const [pendingDish, setPendingDish] = useState(null)
  const [showPassword, setShowPassword] = useState(false)
  const [approvalUserId, setApprovalUserId] = useState(null)

  useEffect(() => {
    const syncAuthPage = () => {
      const isAuthPage = window.location.hash === '#/login'
      setAuthPage(isAuthPage)
      setAuthOpen(isAuthPage)
      if (!isAuthPage) {
        setAuthPrompt('')
        setPendingDish(null)
      }
    }
    window.addEventListener('popstate', syncAuthPage)
    window.addEventListener('hashchange', syncAuthPage)
    return () => {
      window.removeEventListener('popstate', syncAuthPage)
      window.removeEventListener('hashchange', syncAuthPage)
    }
  }, [])

  useEffect(() => {
    if (!account) return
    const headers = account.token ? { Authorization: `Bearer ${account.token}` } : {}
    fetch(`${API}/auth/me`, { headers })
      .then(async (response) => {
        if (response.status === 401) {
          localStorage.removeItem('cuisines-account')
          setAccount(null)
          setRoleView('customer')
          setError('Your session expired. Please sign in again.')
          return null
        }
        const result = await response.json()
        if (!response.ok) throw new Error(result.message || 'Could not verify your session.')
        return result
      })
      .then((result) => {
        if (!result?.data) return
        const refreshedAccount = { ...account, ...result.data, token: account.token }
        if (refreshedAccount.role !== account.role || refreshedAccount.status !== account.status) {
          localStorage.setItem('cuisines-account', JSON.stringify(refreshedAccount))
          setAccount(refreshedAccount)
          setRoleView(refreshedAccount.role)
        }
      })
      .catch((failure) => setError(failure.message || 'Could not verify your session.'))
  }, [account])


  useEffect(() => {
    fetch(`${API}/restaurants`)
      .then((response) => response.json())
      .then((result) => setRestaurants(result.data || []))
      .catch(() => setError('Could not connect to the PHP API. Please start Apache and MySQL.'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!selected) return
    fetch(`${API}/restaurants/${selected.id}`)
      .then((response) => response.json())
      .then((result) => setMenu(result.data?.items || []))
      .catch(() => setMenu([]))
  }, [selected])

  useEffect(() => {
    if (roleView === 'customer') return
    const request = async (path) => {
      const response = await fetch(`${API}/${path}`, { headers: { Authorization: `Bearer ${account?.token}` } })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Could not load dashboard data.')
      return result
    }
    const requests = [request('orders'), request('analytics')]
    if (roleView === 'admin') requests.push(request('users'))
    Promise.all(requests).then(([orderResult, analyticsResult, userResult]) => {
      setDashboardOrders(orderResult.data || [])
      setUsers(userResult?.data || [])
      setAnalytics(analyticsResult.data || null)
    }).catch((failure) => setError(failure.message || 'Could not load dashboard data.'))
  }, [roleView, account?.token])

  const cuisines = ['All', ...new Set(restaurants.map((restaurant) => restaurant.cuisine))]
  const visibleMenu = menu.filter((item) => focusedDishId === null || Number(item.id) === Number(focusedDishId))
  const visibleRestaurants = useMemo(() => restaurants.filter((restaurant) => {
    const matchesCuisine = cuisine === 'All' || restaurant.cuisine === cuisine
    const query = search.toLowerCase()
    const matchesSearch = !query || `${restaurant.name} ${restaurant.cuisine} ${restaurant.description}`.toLowerCase().includes(query)
    const matchesRating = ratingFilter === 'All' || Number(restaurant.rating) >= Number(ratingFilter)
    return matchesCuisine && matchesSearch && matchesRating
  }).sort((a, b) => sortBy === 'Rating' ? Number(b.rating) - Number(a.rating) : sortBy === 'Delivery fee' ? Number(a.delivery_fee) - Number(b.delivery_fee) : 0), [restaurants, cuisine, search, ratingFilter, sortBy])

  const cartCount = cart.reduce((sum, entry) => sum + entry.quantity, 0)
  const subtotal = cart.reduce((sum, entry) => sum + Number(entry.item.price) * entry.quantity, 0)
  const deliveryFee = orderType === 'delivery' && selected ? Number(selected.delivery_fee) : 0
  const total = subtotal + deliveryFee

  const openRestaurant = (restaurant) => {
    setSelected(restaurant)
    setFocusedDishId(null)
    setCart((current) => current.length && current[0].item.restaurant_id !== restaurant.id ? [] : current)
  }

  const searchDishes = async (event) => {
    event.preventDefault()
    const query = search.trim()
    setSearchSubmitted(true)
    setDishResults([])
    if (!query) return

    setSearchLoading(true)
    try {
      const response = await fetch(`${API}/dishes?q=${encodeURIComponent(query)}`)
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Could not search dishes.')
      setDishResults(result.data || [])
    } catch (searchFailure) {
      setError(searchFailure.message || 'Could not search dishes.')
    } finally {
      setSearchLoading(false)
      document.querySelector('.content')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  const openDish = (dish) => {
    const restaurant = restaurants.find((entry) => Number(entry.id) === Number(dish.restaurant_id))
    if (!restaurant) return
    openRestaurant(restaurant)
    setFocusedDishId(Number(dish.id))
  }

  const openAuthPage = (role = 'customer', prompt = '') => {
    if (window.location.hash !== '#/login') {
      window.history.pushState({ authPage: true }, '', `${window.location.pathname}${window.location.search}#/login`)
    }
    setAuthRole(role)
    setAuthMode('login')
    setAuthError('')
    setAuthSuccess('')
    setAuthPrompt(prompt)
    setAuthPage(true)
    setAuthOpen(true)
  }

  const addItemToCart = (item) => {
    setCart((current) => {
      const existing = current.find((entry) => entry.item.id === item.id)
      if (existing) {
        return current.map((entry) => entry.item.id === item.id ? { ...entry, quantity: entry.quantity + 1 } : entry)
      }
      return [...current, { item, quantity: 1 }]
    })
  }

  const addToCart = (item) => {
    if (!account) {
      setPendingDish(item)
      openAuthPage('customer', 'Log in or create a customer account to add dishes and continue your order.')
      return
    }
    addItemToCart(item)
  }

  const closeAuth = () => {
    if (window.location.hash === '#/login') {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
    }
    setAuthOpen(false)
    setAuthPage(false)
    setAuthPrompt('')
    setPendingDish(null)
    setAuthSuccess('')
  }

  const changeQuantity = (itemId, change) => {
    setCart((current) => current
      .map((entry) => entry.item.id === itemId ? { ...entry, quantity: entry.quantity + change } : entry)
      .filter((entry) => entry.quantity > 0))
  }

  const loadOrders = async () => {
    if (!account?.token) {
      openAuthPage('customer', 'Sign in to view your orders.')
      return false
    }
    const response = await fetch(`${API}/orders`, { headers: { Authorization: `Bearer ${account.token}` } })
    const result = await response.json()
    if (!response.ok) {
      setError(result.message || 'Could not load your orders.')
      return false
    }
    setOrders(result.data || [])
    return true
  }

  const submitAuth = async (event) => {
    event.preventDefault()
    setAuthError('')
    setAuthSuccess('')
    const email = authEmail.trim().toLowerCase()
    if (!email || !email.includes('@')) {
      setAuthError('Enter a valid email address.')
      return
    }
    if (authPassword.length < 8) {
      setAuthError('Password must be at least 8 characters.')
      return
    }
    if (authMode === 'register' && !authName.trim()) {
      setAuthError('Enter your full name.')
      return
    }

    setAuthLoading(true)
    try {
      const endpoint = authMode === 'register' ? 'register' : 'login'
      const payload = authMode === 'register'
        ? { name: authName.trim(), email, password: authPassword, role: authRole, phone: authPhone }
        : { email, password: authPassword }
      const response = await fetch(`${API}/auth/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Authentication failed.')

      const nextAccount = result.data
      if (authMode === 'register' && nextAccount.status === 'pending') {
        setAuthMode('login')
        setAuthPassword('')
        setAuthSuccess('Registration submitted. Your account is waiting for admin approval; you can sign in once it is approved.')
        setPendingDish(null)
        return
      }
      if (!nextAccount.token) throw new Error('Could not start your account session. Please try again.')
      localStorage.setItem('cuisines-account', JSON.stringify(nextAccount))
      setAccount(nextAccount)
      setAuthPassword('')
      setShowPassword(false)
      setAuthError('')
      setAuthPrompt('')
      setAuthOpen(false)
      setAuthPage(false)
      if (window.location.hash === '#/login') {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
      }
      if (pendingDish) {
        addItemToCart(pendingDish)
        setPendingDish(null)
      }
      setRoleView(nextAccount.role === 'owner' ? 'owner'
        : nextAccount.role === 'admin' ? 'admin'
        : nextAccount.role === 'rider' ? 'rider' : 'customer')
    } catch (authFailure) {
      setAuthError(authFailure.message)
    } finally {
      setAuthLoading(false)
    }
  }

  const logout = async () => {
    let logoutError = ''
    try {
      if (account?.token) {
        const response = await fetch(`${API}/auth/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${account.token}` },
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.message || 'Could not revoke the server session.')
      }
    } catch (failure) {
      logoutError = failure.message || 'Could not revoke the server session.'
    }
    localStorage.removeItem('cuisines-account')
    setAccount(null)
    setRoleView('customer')
    setSelected(null)
    setAccountMenuOpen(false)
    if (logoutError) setError(`You have been logged out locally, but ${logoutError}`)
  }

  const closePasswordChange = () => {
    setPasswordOpen(false)
    setCurrentPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setPasswordError('')
    setPasswordMessage('')
  }

  const updatePassword = async (event) => {
    event.preventDefault()
    setPasswordError('')
    setPasswordMessage('')
    if (!currentPassword) {
      setPasswordError('Enter your current password.')
      return
    }
    if (newPassword.length < 8) {
      setPasswordError('Your new password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.')
      return
    }

    setPasswordLoading(true)
    try {
      const response = await fetch(`${API}/auth/password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.token}` },
        body: JSON.stringify({
          user_id: account.id,
          current_password: currentPassword,
          new_password: newPassword,
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Could not update password.')
      setPasswordMessage(result.message || 'Password updated successfully.')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (failure) {
      setPasswordError(failure.message || 'Could not update password.')
    } finally {
      setPasswordLoading(false)
    }
  }

  const placeOrder = async () => {
    if (!selected || cart.length === 0) return
    if (orderType === 'delivery' && (!address.trim() || !phone.trim())) {
      setError('Enter a delivery address and phone number.')
      return
    }
    if (payment === 'mobile_money') {
      const digits = mobileNumber.replace(/\D/g, '')
      if (!['mtn', 'airtel'].includes(mobileProvider) || digits.length < 9) {
        setError('Choose MTN or Airtel and enter a valid Mobile Money number.')
        return
      }
      setPaymentError('')
      setMobilePin('')
      setPaymentPromptOpen(true)
      return
    }
    await submitOrder()
  }

  const updateOrderStatus = async (orderId, status) => {
    try {
      const response = await fetch(`${API}/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.token}` },
        body: JSON.stringify({ status }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Could not update the order.')
      setDashboardOrders((current) => current.map((order) => Number(order.id) === Number(orderId) ? { ...order, status } : order))
    } catch (failure) {
      setError(failure.message || 'Could not update the order.')
    }
  }

  const updateUserStatus = async (userId, status) => {
    setApprovalUserId(userId)
    try {
      const response = await fetch(`${API}/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.token}` },
        body: JSON.stringify({ status }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message || 'Could not update account approval.')
      setUsers((current) => current.map((user) => Number(user.id) === Number(userId) ? { ...user, status: result.data.status } : user))
    } catch (failure) {
      setError(failure.message || 'Could not update account approval.')
    } finally {
      setApprovalUserId(null)
    }
  }

  const submitOrder = async () => {
    if (!selected || cart.length === 0) return false
    setError('')
    const response = await fetch(`${API}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${account.token}` },
      body: JSON.stringify({
        restaurant_id: selected.id,
        items: cart,
        order_type: orderType,
        payment_method: payment === 'mobile_money' ? `${mobileProvider.toUpperCase()} Mobile Money` : payment,
        mobile_provider: payment === 'mobile_money' ? mobileProvider : null,
        mobile_number: payment === 'mobile_money' ? mobileNumber : null,
        mobile_money_confirmed: payment === 'mobile_money',
        address,
        phone,
        instructions,
      }),
    })
    const result = await response.json()
    if (!response.ok) {
      setError(result.message || 'Could not place the order.')
      return false
    }
    setCart([])
    setCartOpen(false)
    await loadOrders()
    setOrdersOpen(true)
    return true
  }

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => setSelected(null)}>
          <span className="brand-mark">C</span>
          <span>Cuisines</span>
        </button>
        {roleView !== 'admin' && (
          <nav className="nav">
            <button onClick={() => { setRoleView('customer'); setSelected(null); setOrdersOpen(false) }}>Discover</button>
            <button onClick={async () => { if (await loadOrders()) setOrdersOpen(true) }}>My Orders</button>
          </nav>
        )}
        <div className="header-actions">
          <button className="location">Gulu, UG</button>
          <button className="cart-button" onClick={() => setCartOpen(true)}>
            Cart <span>{cartCount}</span>
          </button>
          {account ? (
            <div className="account-menu">
              <button
                className="auth-button"
                aria-expanded={accountMenuOpen}
                onClick={() => setAccountMenuOpen((isOpen) => !isOpen)}
              >
                {account.name || 'Account'}
              </button>
              {accountMenuOpen && (
                <div className="account-menu-dropdown">
                  <button onClick={() => {
                    setAccountMenuOpen(false)
                    setPasswordOpen(true)
                    setPasswordError('')
                    setPasswordMessage('')
                  }}>Update password</button>
                  <button onClick={logout}>Logout</button>
                </div>
              )}
            </div>
          ) : (
            <button className="auth-button" onClick={() => openAuthPage()}>Login</button>
          )}
        </div>
      </header>

      {error && <div className="alert">{error}<button onClick={() => setError('')}>×</button></div>}

      {authOpen && (
        <div className={authPage ? 'auth-page' : 'overlay'} onMouseDown={(event) => !authPage && event.target === event.currentTarget && closeAuth()}>
          <aside className={authPage ? 'auth-panel auth-page-panel' : 'auth-panel'}>
            <button className="auth-close" onClick={closeAuth}>×</button>
            <div className="auth-brand"><span className="brand-mark">C</span><b>Cuisines</b></div>
            <p className="eyebrow">{authMode === 'login' ? 'Welcome back' : 'Join Cuisines'}</p>
            <h2>{authMode === 'login' ? 'Sign in to your account' : 'Create your account'}</h2>
            {authPrompt && <p className="auth-prompt">{authPrompt}</p>}
            <div className="auth-tabs">
              <button className={authMode === 'login' ? 'active' : ''} onClick={() => { setAuthMode('login'); setAuthError(''); setAuthSuccess('') }}>Log in</button>
              <button className={authMode === 'register' ? 'active' : ''} onClick={() => { setAuthMode('register'); setAuthError(''); setAuthSuccess('') }}>Register</button>
            </div>
            <form className="auth-form" onSubmit={submitAuth}>
              {authMode === 'register' && (
                <label>Full name<input value={authName} onChange={(event) => setAuthName(event.target.value)} placeholder="e.g. Amina N." autoComplete="name" /></label>
              )}
              <label>Email address<input type="email" value={authEmail} onChange={(event) => setAuthEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" /></label>
              {authMode === 'register' && (
                <>
                  <label>Phone number<input value={authPhone} onChange={(event) => setAuthPhone(event.target.value)} placeholder="+256..." autoComplete="tel" /></label>
                  <label>Account type
                    <select value={authRole} onChange={(event) => setAuthRole(event.target.value)}>
                      <option value="customer">Customer</option>
                      <option value="owner">Restaurant owner</option>
                      <option value="rider">Rider</option>
                    </select>
                  </label>
                </>
              )}
              <label>Password
                <div className="password-field">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={authPassword}
                    onChange={(event) => setAuthPassword(event.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </label>
              {authError && <div className="auth-error">{authError}</div>}
              {authSuccess && <div className="password-success">{authSuccess}</div>}
              <button className="auth-submit" type="submit" disabled={authLoading}>
                {authLoading ? 'Please wait...' : authMode === 'login' ? 'Sign in' : 'Create account'}
              </button>
            </form>
          </aside>
        </div>
      )}

      {passwordOpen && (
        <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && closePasswordChange()}>
          <aside className="auth-panel">
            <button className="auth-close" onClick={closePasswordChange}>×</button>
            <p className="eyebrow">Account security</p>
            <h2>Update password</h2>
            <form className="auth-form" onSubmit={updatePassword}>
              <label>Current password
                <input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(event) => setCurrentPassword(event.target.value)}
                />
              </label>
              <label>New password
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  minLength={8}
                />
              </label>
              <label>Confirm new password
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  minLength={8}
                />
              </label>
              {passwordError && <div className="auth-error">{passwordError}</div>}
              {passwordMessage && <div className="password-success">{passwordMessage}</div>}
              <button className="auth-submit" type="submit" disabled={passwordLoading}>
                {passwordLoading ? 'Updating...' : 'Update password'}
              </button>
            </form>
          </aside>
        </div>
      )}

      {roleView === 'owner' ? (
        <main className="dashboard">
          <div className="dashboard-head"><div><p className="eyebrow">Restaurant owner</p><h1>Order dashboard</h1></div><button className="location">Business open</button></div>
          <div className="metric-grid">
            <article><span>Today's revenue</span><b>{money(analytics?.revenue || 0)}</b><small>All-time platform revenue</small></article>
            <article><span>Orders</span><b>{analytics?.orders || 0}</b><small>{dashboardOrders.filter((order) => order.status === 'received').length} need attention</small></article>
            <article><span>Menu items</span><b>{menu.length || 9}</b><small>Across listed restaurants</small></article>
          </div>
          <section className="dashboard-section">
            <h2>Incoming orders</h2>
            {dashboardOrders.length === 0 ? <div className="state">No incoming orders.</div> : dashboardOrders.map((order) => (
              <article className="owner-order" key={order.id}>
                <div><b>Order #{order.id}</b><span>{order.order_type} · {order.payment_method}</span></div>
                <p>{order.items?.map((item) => `${item.quantity}× ${item.name}`).join(', ')}</p>
                <div className="owner-actions">
                  <button onClick={() => updateOrderStatus(order.id, 'preparing')}>Accept</button>
                  <button onClick={() => updateOrderStatus(order.id, 'rejected')}>Reject</button>
                  <button onClick={() => updateOrderStatus(order.id, 'ready')}>Mark ready</button>
                </div>
              </article>
            ))}
          </section>
        </main>
      ) : roleView === 'admin' ? (
        <main className="dashboard">
          <div className="dashboard-head"><div><p className="eyebrow">Platform owner</p><h1>Admin control center</h1></div></div>
          <div className="metric-grid">
            <article><span>Revenue</span><b>{money(analytics?.revenue || 0)}</b></article>
            <article><span>Total orders</span><b>{analytics?.orders || 0}</b></article>
            <article><span>Users</span><b>{analytics?.users || 0}</b></article>
            <article><span>Restaurants</span><b>{analytics?.restaurants || 0}</b></article>
          </div>
          <section className="dashboard-section">
            <h2>Users and access</h2>
            <div className="table">
              <div className="table-head"><b>Name</b><b>Role</b><b>Status</b><b>Actions</b></div>
              {users.map((user) => (
                <div className="table-row" key={user.id}>
                  <span>{user.name}</span>
                  <span>{user.role}</span>
                  <span>{user.status}</span>
                  <div className="user-approval-actions">
                    {['owner', 'rider'].includes(user.role) && user.status === 'pending' ? (
                      <>
                        <button disabled={approvalUserId === user.id} onClick={() => updateUserStatus(user.id, 'active')}>Approve</button>
                        <button disabled={approvalUserId === user.id} onClick={() => updateUserStatus(user.id, 'suspended')}>Reject</button>
                      </>
                    ) : <span>—</span>}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </main>
      ) : roleView === 'rider' ? (
        <main className="dashboard">
          <div className="dashboard-head"><div><p className="eyebrow">Delivery partner</p><h1>Rider workspace</h1></div><button className="location">Available</button></div>
          <div className="metric-grid">
            <article><span>Today's deliveries</span><b>{dashboardOrders.filter((order) => order.status === 'out_for_delivery').length}</b></article>
            <article><span>Active earnings</span><b>{money(dashboardOrders.reduce((sum, order) => sum + (order.status === 'delivered' ? 5000 : 0), 0))}</b></article>
            <article><span>Rating</span><b>4.9 ★</b></article>
          </div>
          <section className="dashboard-section">
            <h2>Assigned deliveries</h2>
            {dashboardOrders.filter((order) => ['received','preparing','ready','out_for_delivery'].includes(order.status)).map((order) => (
              <article className="owner-order" key={order.id}>
                <div><b>Order #{order.id}</b><span>{order.address || 'Gulu delivery'}</span></div>
                <p>{order.items?.map((item) => `${item.quantity}× ${item.name}`).join(', ')}</p>
                <div className="owner-actions"><button onClick={() => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.address || 'Gulu')}`, '_blank')}>Navigate</button><button>Open chat</button></div>
              </article>
            ))}
          </section>
        </main>
      ) : !selected ? (
        <main>
          <section className="hero">
            <div className="hero-copy">
              <p className="eyebrow">Local favourites, delivered</p>
              <h1>What are you craving today?</h1>
              <form className="search-box" onSubmit={searchDishes}>
                <button type="submit" aria-label="Search dishes and restaurants" title="Search">⌕</button>
                <input
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value)
                    setSearchSubmitted(false)
                    setDishResults([])
                  }}
                  placeholder="Search dishes, restaurants or cuisines"
                />
                {search && (
                  <button type="button" className="clear-search" onClick={() => setSearch('')} aria-label="Clear search" title="Clear">×</button>
                )}
              </form>
            </div>
          </section>

          <section className="content">
            {searchSubmitted && search.trim() && (
              <section className="dish-search-results">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">Dish search</p>
                    <h2>Matching dishes</h2>
                  </div>
                </div>
                {searchLoading ? (
                  <div className="state">Searching dishes...</div>
                ) : dishResults.length === 0 ? (
                  <div className="state">No dishes found. Try another search.</div>
                ) : (
                  <div className="menu-grid">
                    {dishResults.map((item) => (
                      <article className="menu-card" key={item.id}>
                        <img src={item.image || '/dish.svg'} alt={item.name} onError={(event) => { event.currentTarget.src = '/dish.svg' }} />
                        <div className="menu-info">
                          <div>
                            <span className="dietary">{item.restaurant_name}</span>
                            <h3>{item.name}</h3>
                            <p>{item.description}</p>
                          </div>
                          <div className="menu-footer">
                            <b>{money(item.price)}</b>
                            <button onClick={() => openDish(item)}>View dish</button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            )}
            <div className="section-heading">
              <div>
                <p className="eyebrow">Explore Cuisines</p>
                <h2>Popular Dishes</h2>
              </div>
              <div className="filters">
                {cuisines.map((name) => (
                  <button key={name} className={cuisine === name ? 'active' : ''} onClick={() => setCuisine(name)}>{name}</button>
                ))}
                <select className="filter-select" value={ratingFilter} onChange={(event) => setRatingFilter(event.target.value)} aria-label="Minimum rating">
                  <option>All</option><option value="4.5">4.5+ rating</option><option value="4.7">4.7+ rating</option>
                </select>
                <select className="filter-select" value={sortBy} onChange={(event) => setSortBy(event.target.value)} aria-label="Sort restaurants">
                  <option>Recommended</option><option>Rating</option><option>Delivery fee</option>
                </select>
              </div>
            </div>

            {loading ? (
              <div className="state">Loading restaurant...</div>
            ) : (
              <div className="restaurant-grid">
                {visibleRestaurants.map((restaurant) => (
                  <article className="restaurant-card" key={restaurant.id} onClick={() => openRestaurant(restaurant)}>
                    <div className="card-image">
                      <img src={restaurant.image || '/dish.svg'} alt={restaurant.name} onError={(event) => { event.currentTarget.src = '/dish.svg' }} />
                      <span className="rating">★ {restaurant.rating}</span>
                    </div>
                    <div className="card-body">
                      <h3>{restaurant.name}</h3>
                      <p>{restaurant.cuisine} · {restaurant.description}</p>
                      <div className="meta"><span>{restaurant.delivery_time}</span><span>{restaurant.distance}</span><span>Delivery {money(restaurant.delivery_fee)}</span></div>
                      <button className={favoriteIds.includes(restaurant.id) ? 'favorite active' : 'favorite'} onClick={(event) => {
                        event.stopPropagation()
                        setFavoriteIds((current) => current.includes(restaurant.id) ? current.filter((id) => id !== restaurant.id) : [...current, restaurant.id])
                      }} aria-label="Favorite restaurant">♥</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </main>
      ) : (
        <main>
          <section className="restaurant-hero" style={{ backgroundImage: `linear-gradient(90deg, rgba(20,25,19,.92), rgba(20,25,19,.25)), url(${selected.image})` }}>
            <button className="back" onClick={() => setSelected(null)}>← All restaurants</button>
            <div>
              <span className="cuisine-pill">{selected.cuisine}</span>
              <h1>{selected.name}</h1>
              <p>{selected.description}</p>
              <div className="restaurant-meta"><b>★ {selected.rating}</b><span>{selected.delivery_time}</span><span>{selected.distance}</span></div>
            </div>
          </section>
          <section className="menu-layout">
            <div>
              <div className="section-heading"><h2>Popular dishes</h2></div>
              <div className="menu-grid">
                {visibleMenu.map((item) => (
                  <article className="menu-card" key={item.id}>
                    <img src={item.image || '/dish.svg'} alt={item.name} onError={(event) => { event.currentTarget.src = '/dish.svg' }} />
                    <div className="menu-info">
                      <div>
                        <span className="dietary">{item.dietary || item.category}</span>
                        <h3>{item.name}</h3>
                        <p>{item.description}</p>
                      </div>
                      <div className="menu-footer">
                        <b>{money(item.price)}</b>
                        <button disabled={Boolean(item.sold_out)} onClick={() => addToCart(item)}>
                          {item.sold_out ? 'Sold out' : account ? '+ Add' : 'Sign in to add'}
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>
            <aside className="side-cart">
              <h3>Your order</h3>
              {cart.length === 0 ? <p className="empty">Your cart is empty</p> : cart.map((entry) => (
                <div className="cart-row" key={entry.item.id}>
                  <div><b>{entry.item.name}</b><span>{money(entry.item.price)}</span></div>
                  <div className="quantity">
                    <button onClick={() => changeQuantity(entry.item.id, -1)}>−</button>
                    <span>{entry.quantity}</span>
                    <button onClick={() => changeQuantity(entry.item.id, 1)}>+</button>
                  </div>
                </div>
              ))}
              {cart.length > 0 && <button className="checkout" onClick={() => setCartOpen(true)}>Go to checkout · {money(subtotal)}</button>}
            </aside>
          </section>
        </main>
      )}

      {cartOpen && (
        <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && setCartOpen(false)}>
          <aside className="drawer">
            <div className="drawer-head"><h2>Checkout</h2><button onClick={() => setCartOpen(false)}>×</button></div>
            {cart.length === 0 ? (
              <div className="state">Your cart is empty.</div>
            ) : (
              <>
                <div className="order-type">
                  {['delivery', 'pickup', 'dine-in'].map((type) => (
                    <button key={type} className={orderType === type ? 'active' : ''} onClick={() => setOrderType(type)}>
                      {type === 'dine-in' ? 'Dine-in' : type[0].toUpperCase() + type.slice(1)}
                    </button>
                  ))}
                </div>
                <div className="checkout-fields">
                  {orderType === 'delivery' && (
                    <>
                      <label>Delivery address<input value={address} onChange={(event) => setAddress(event.target.value)} /></label>
                      <label>Phone number<input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+256..." /></label>
                    </>
                  )}
                  {orderType === 'dine-in' && <label>Table number<input placeholder="e.g. Table 12" /></label>}
                  <label>Item preference
                    <select value={customOption} onChange={(event) => setCustomOption(event.target.value)}>
                      <option>Regular</option><option>Large</option><option>Extra portion</option><option>No spice</option>
                    </select>
                  </label>
                  <label className="schedule-label"><input type="checkbox" checked={scheduled} onChange={(event) => setScheduled(event.target.checked)} /> Schedule this order</label>
                  <label>Special instructions<textarea value={instructions} onChange={(event) => setInstructions(event.target.value)} placeholder="Extra notes for the restaurant" /></label>
                  <label>Payment method
                    <select value={payment} onChange={(event) => setPayment(event.target.value)}>
                      <option value="mobile_money">MTN / Airtel Money</option>
                      <option value="card">Card</option>
                      <option value="cash">Cash</option>
                    </select>
                  </label>
                  {payment === 'mobile_money' && (
                    <>
                      <label>Mobile Money provider
                        <select value={mobileProvider} onChange={(event) => setMobileProvider(event.target.value)}>
                          <option value="mtn">MTN Mobile Money</option>
                          <option value="airtel">Airtel Money</option>
                        </select>
                      </label>
                      <label>{mobileProvider === 'mtn' ? 'MTN' : 'Airtel'} Mobile Money number
                        <input
                          type="tel"
                          inputMode="tel"
                          value={mobileNumber}
                          onChange={(event) => setMobileNumber(event.target.value.replace(/[^\d+]/g, '').slice(0, 15))}
                          placeholder="+256..."
                        />
                      </label>
                    </>
                  )}
                </div>
                <div className="totals">
                  <div><span>Subtotal</span><b>{money(subtotal)}</b></div>
                  <div><span>Delivery</span><b>{money(deliveryFee)}</b></div>
                  <div className="grand-total"><span>Total</span><b>{money(total)}</b></div>
                </div>
                <button className="place-order" onClick={placeOrder}>Place order · {money(total)}</button>
              </>
            )}
          </aside>
        </div>
      )}

      {paymentPromptOpen && (
        <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && setPaymentPromptOpen(false)}>
          <aside className="drawer payment-confirmation">
            <div className="drawer-head">
              <h2>Confirm Mobile Money payment</h2>
              <button type="button" onClick={() => setPaymentPromptOpen(false)}>×</button>
            </div>
            <p>Paying <b>{money(total)}</b> with <b>{mobileProvider === 'mtn' ? 'MTN Mobile Money' : 'Airtel Money'}</b>.</p>
            <p className="masked-number">{mobileNumber}</p>
            {paymentError && <div className="payment-error">{paymentError}</div>}
            <label>Mobile Money PIN
              <input
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                value={mobilePin}
                onChange={(event) => setMobilePin(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter PIN"
              />
            </label>
            <button
              className="place-order"
              disabled={mobilePin.length < 4}
              onClick={async () => {
                setPaymentError('')
                try {
                  const placed = await submitOrder()
                  if (placed) {
                    setPaymentPromptOpen(false)
                    setMobilePin('')
                  } else {
                    setPaymentError('Payment could not be confirmed. Please verify the details.')
                  }
                } catch {
                  setPaymentError('Payment confirmation failed. Please try again.')
                }
              }}
            >
              Confirm and place order
            </button>
          </aside>
        </div>
      )}

      {ordersOpen && (
        <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && setOrdersOpen(false)}>
          <aside className="drawer">
            <div className="drawer-head"><h2>My orders</h2><button onClick={() => setOrdersOpen(false)}>×</button></div>
            {orders.length === 0 ? <div className="state">No orders yet.</div> : orders.map((order) => (
              <article className="order-card" key={order.id}>
                <div><b>#{order.id} · {order.restaurant_name}</b><span className={`status ${order.status}`}>{order.status.replaceAll('_', ' ')}</span></div>
                <p>{order.items?.map((item) => `${item.quantity}× ${item.name}`).join(', ')}</p>
                <b>{money(order.total)}</b>
              </article>
            ))}
          </aside>
        </div>
      )}
    </div>
  )
}

export default App
