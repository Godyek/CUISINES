import * as SecureStore from 'expo-secure-store';
import * as Location from 'expo-location';
import axios, { AxiosResponse } from 'axios';
import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, FlatList, Image, Modal, Platform, Pressable,
  Linking, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

type Restaurant = { id: number; name: string; cuisine: string; rating: number; delivery_fee: number; delivery_time: string; distance: string; image: string; description: string; open?: number };
type Item = { id: number; restaurant_id: number; name: string; description: string; price: number; price_label?: string; image: string; category: string; dietary: string; sold_out: number };
type CartItem = { item: Item; quantity: number };
type OrderItem = { id: number; name: string; price: number; quantity: number; subtotal: number };
type Order = { id: number; user_id?: number; customer_name?: string | null; restaurant_name: string; items: OrderItem[]; total: number; status: string; order_type: string; payment_method: string; payment_status: string; payment_updated_at?: string | null; created_at: string; address?: string; phone?: string; customer_latitude?: number | null; customer_longitude?: number | null; customer_location_updated_at?: string | null };
type UserAccount = { id: number; name: string; email: string; phone?: string | null; role: 'customer' | 'owner' | 'admin' | 'rider' | 'staff'; staff_role?: string; status: string; token: string };

const normalizeApiUrl = (url: string) =>
  url.replace(/\/+$/, '').replace(/\/Cuisiness(?=\/|$)/i, '/Cuisines');

const configuredApi = normalizeApiUrl(process.env.EXPO_PUBLIC_API_URL || '');
const metroHost = Constants.expoConfig?.hostUri?.split('/')[0]?.split(':')[0] || '';
const metroApi = metroHost ? normalizeApiUrl(`http://${metroHost}/Cuisines/api`) : '';
const apiHost = metroHost || configuredApi.match(/^https?:\/\/([^/]+)/)?.[1]?.split(':')[0] || '';

const storage = {
  getItem: async (key: string): Promise<string | null> => {
    if (Platform.OS === 'web') {
      return globalThis.localStorage?.getItem(key) ?? null;
    }
    try {
      return await SecureStore.getItemAsync(key);
    } catch {
      return null;
    }
  },
  setItem: async (key: string, value: string): Promise<void> => {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.setItem(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  },
  removeItem: async (key: string): Promise<void> => {
    if (Platform.OS === 'web') {
      globalThis.localStorage?.removeItem(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  },
};

const money = (value: number) => `UGX ${value.toLocaleString()}`;
const RIDER_COMMISSION_RATE = 0.1;
const paidDeliveryOrders = (orders: Order[]) => orders.filter(order =>
  order.payment_status === 'paid' &&
  order.order_type === 'delivery' &&
  !['cancelled', 'rejected'].includes(order.status),
);
const estimateRiderEarnings = (orders: Order[]) =>
  paidDeliveryOrders(orders).reduce((sum, order) => sum + Math.round(order.total * RIDER_COMMISSION_RATE), 0);
const distanceBetweenCoordinates = (
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number },
) => {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const a = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(from.latitude)) * Math.cos(radians(to.latitude)) *
    Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};
const fallbackImage = 'https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=900&q=80';

const safeImageUri = (image?: string) =>
  image && (image.startsWith('http://') || image.startsWith('https://'))
    ? image
    : image && image.startsWith('/')
      ? `http://${apiHost || 'localhost'}${image}`
      : fallbackImage;

export default function App() {
  const [tab, setTab] = useState<'discover' | 'orders' | 'favorites' | 'dashboard' | 'admin' | 'rider'>('discover');
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selected, setSelected] = useState<Restaurant | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [expandedCustomerId, setExpandedCustomerId] = useState<number | null>(null);
  const [favorites, setFavorites] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [sortMode, setSortMode] = useState<'rating' | 'distance' | 'delivery' | 'all'>('all');
  const [orderType, setOrderType] = useState('delivery');
  const [payment, setPayment] = useState('mobile_money');
  const [mobileMoneyNetwork, setMobileMoneyNetwork] = useState<'mtn' | 'airtel'>('mtn');
  const [mobileMoneyNumber, setMobileMoneyNumber] = useState('');
  const [address, setAddress] = useState('Gulu');
  const [phone, setPhone] = useState('');
  const [instructions, setInstructions] = useState('');
  const [savedAddress, setSavedAddress] = useState('Gulu');
  const [scheduledOrder, setScheduledOrder] = useState(false);
  const [analytics, setAnalytics] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [deletingUserId, setDeletingUserId] = useState<number | null>(null);
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [accountOpen, setAccountOpen] = useState(true);
  const [profileEditing, setProfileEditing] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profileEmail, setProfileEmail] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authRole, setAuthRole] = useState<'customer' | 'owner' | 'rider'>('customer');
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [showNewAdminPassword, setShowNewAdminPassword] = useState(false);
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [newStaffRole, setNewStaffRole] = useState('kitchen');
  const [creatingStaff, setCreatingStaff] = useState(false);
  const [staffQueueError, setStaffQueueError] = useState('');
  const [resetPasswordEmail, setResetPasswordEmail] = useState('');
  const [resetPasswordValue, setResetPasswordValue] = useState('');
  const [confirmResetPassword, setConfirmResetPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [apiUrl, setApiUrl] = useState(configuredApi || metroApi);
  const [customerLatitude, setCustomerLatitude] = useState<number | null>(null);
  const [customerLongitude, setCustomerLongitude] = useState<number | null>(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [riderPosition, setRiderPosition] = useState<{ latitude: number; longitude: number } | null>(null);
  const [riderLocationError, setRiderLocationError] = useState('');
  const riderDashboardScrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const riderLiveSectionOffset = useRef(0);
  const riderOrdersSectionOffset = useRef(0);
  const activeCustomerOrderId = account?.role === 'customer'
    ? orders.find(order =>
      Number(order.user_id) === Number(account.id) &&
      order.order_type === 'delivery' &&
      !['cancelled', 'rejected', 'delivered'].includes(order.status),
    )?.id ?? null
    : null;
  const activeRiderOrderId = account?.role === 'rider'
    ? orders.find(order =>
      order.order_type === 'delivery' &&
      order.payment_status === 'paid' &&
      order.status === 'out_for_delivery',
    )?.id ?? null
    : null;

  useEffect(() => {
    (async () => {
      try {
        const saved = await storage.getItem('cuisines-cart');
        if (saved) setCart(JSON.parse(saved));
        const savedApiUrl = await storage.getItem('cuisines-api-url');
        const savedCredentials = await storage.getItem('cuisines-saved-credentials');
        if (savedCredentials) {
          const credentials = JSON.parse(savedCredentials) as { email?: string };
          if (credentials.email) setAuthEmail(credentials.email);
        }
        const savedAccount = await storage.getItem('cuisines-account');
        if (savedAccount) {
          const saved: UserAccount = JSON.parse(savedAccount);
          setAccount(saved);
          if (saved.role === 'admin') setTab('admin');
          else if (saved.role === 'owner' || saved.role === 'staff') setTab('dashboard');
          else if (saved.role === 'rider') setTab('rider');
          else setTab('discover');
        }
        let apiConnected = false;
        const apiCandidates = Array.from(new Set([
          Platform.OS === 'web' ? normalizeApiUrl('http://localhost/Cuisines/api') : '',
          configuredApi,
          metroApi,
          Platform.OS === 'android' ? normalizeApiUrl('http://10.0.2.2/Cuisines/api') : '',
          savedApiUrl ? normalizeApiUrl(savedApiUrl) : '',
        ].filter(Boolean)));
        for (const candidate of apiCandidates) {
          try {
            await axios.get(`${candidate}/health`, { timeout: 15000 });
            setApiUrl(candidate);
            await storage.setItem('cuisines-api-url', candidate);
            apiConnected = true;

            const load = async (path: string, params?: Record<string, number>) => {
              try {
                const response = await axios.get(`${candidate}${path}`, { params, timeout: 15000 });
                return response.data.data;
              } catch {
                return null;
              }
            };
            const [restaurantData, orderData, favoriteData, analyticsData, userData] = await Promise.all([
              load('/restaurants'),
              load('/orders'),
              load('/favorites', { user_id: 0 }),
              load('/analytics'),
              load('/users'),
            ]);
            setRestaurants(restaurantData || []);
            setOrders(orderData || []);
            setFavorites((favoriteData || []).map((id: number) => Number(id)));
            setAnalytics(analyticsData);
            setUsers(userData || []);
            break;
          } catch {
            continue;
          }
        }
        if (!apiConnected) throw new Error('API unavailable');
      } catch {
        Alert.alert(
          'Connection error',
          'Could not reach the API. Make sure Apache and MySQL are running and the device can access this computer.',
        );
      } finally {
        setLoading(false);
        setAuthReady(true);
      }
    })();
  }, []);

  useEffect(() => { storage.setItem('cuisines-cart', JSON.stringify(cart)).catch(() => undefined); }, [cart]);
  useEffect(() => {
    if (account) storage.setItem('cuisines-account', JSON.stringify(account)).catch(() => undefined);
    else storage.removeItem('cuisines-account').catch(() => undefined);
  }, [account]);

  useEffect(() => {
    if (!account || !['customer', 'staff', 'rider', 'admin', 'owner'].includes(account.role)) return;

    let active = true;
    let initialized = false;
    let refreshing = false;
    const previousPaymentStatuses = new Map<number, string>();
    const previousOrderStatuses = new Map<number, string>();
    const refreshOrders = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const response = await axios.get(`${apiUrl}/orders`, {
          headers: { Authorization: `Bearer ${account.token}` },
          timeout: 10000,
        });
        if (!active) return;

        const nextOrders: Order[] = response.data.data || [];
        const newlyPaidOrders = account.role === 'staff' && initialized
          ? nextOrders.filter(order =>
            order.payment_status === 'paid' && previousPaymentStatuses.get(order.id) !== 'paid',
          )
          : [];
        const newlyReadyDeliveries = account.role === 'rider' && initialized
          ? nextOrders.filter(order =>
            order.payment_status === 'paid' &&
            order.order_type === 'delivery' &&
            order.status === 'ready' &&
            previousOrderStatuses.get(order.id) !== 'ready',
          )
          : [];
        nextOrders.forEach(order => {
          previousPaymentStatuses.set(order.id, order.payment_status);
          previousOrderStatuses.set(order.id, order.status);
        });
        initialized = true;
        setOrders(nextOrders);
        setStaffQueueError('');
        if (newlyPaidOrders.length > 0) {
          const orderList = newlyPaidOrders.map(order => `#${order.id}`).join(', ');
          Alert.alert(
            newlyPaidOrders.length === 1 ? 'New paid order' : 'New paid orders',
            `${orderList} ${newlyPaidOrders.length === 1 ? 'is' : 'are'} ready to pack.`,
          );
        }
        if (newlyReadyDeliveries.length > 0) {
          const orderList = newlyReadyDeliveries.map(order => `#${order.id}`).join(', ');
          Alert.alert(
            newlyReadyDeliveries.length === 1 ? 'Delivery ready' : 'Deliveries ready',
            `${orderList} ${newlyReadyDeliveries.length === 1 ? 'is' : 'are'} packed and ready for pickup.`,
          );
        }
      } catch (error: any) {
        if (active) {
          setStaffQueueError(error?.response?.data?.message || 'Could not refresh paid orders. Check your connection.');
        }
      } finally {
        refreshing = false;
      }
    };

    void refreshOrders();
    const interval = setInterval(() => { void refreshOrders(); }, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [account?.id, account?.role, account?.token, apiUrl]);

  useEffect(() => {
    if (account?.role !== 'customer' || activeCustomerOrderId === null) return;

    let active = true;
    let subscription: Location.LocationSubscription | null = null;
    (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!active) return;
        if (!permission.granted) {
          Alert.alert('Location permission needed', 'Allow location access to share your live delivery location with the rider.');
          return;
        }
        const nextSubscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 10000,
            distanceInterval: 10,
          },
          async position => {
            setCustomerLatitude(position.coords.latitude);
            setCustomerLongitude(position.coords.longitude);
            try {
              await axios.patch(`${apiUrl}/orders/${activeCustomerOrderId}/location`, {
                customer_latitude: position.coords.latitude,
                customer_longitude: position.coords.longitude,
              }, { timeout: 5000 });
            } catch {
              // Location updates are retried on the next position change.
            }
          },
        );
        if (active) subscription = nextSubscription;
        else nextSubscription.remove();
      } catch (error: any) {
        if (active) {
          Alert.alert('Live location unavailable', error?.message || 'Could not share the customer location.');
        }
      }
    })();
    return () => {
      active = false;
      subscription?.remove();
    };
  }, [account?.role, activeCustomerOrderId, apiUrl]);

  useEffect(() => {
    if (account?.role !== 'rider' || activeRiderOrderId === null) {
      setRiderPosition(null);
      setRiderLocationError('');
      return;
    }

    let active = true;
    let subscription: Location.LocationSubscription | null = null;
    (async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!active) return;
        if (!permission.granted) {
          setRiderLocationError('Allow location access to show your live position during delivery.');
          return;
        }

        const currentPosition = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        if (!active) return;
        setRiderPosition({
          latitude: currentPosition.coords.latitude,
          longitude: currentPosition.coords.longitude,
        });
        setRiderLocationError('');

        const nextSubscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.High,
            timeInterval: 5000,
            distanceInterval: 5,
          },
          position => {
            if (!active) return;
            setRiderPosition({
              latitude: position.coords.latitude,
              longitude: position.coords.longitude,
            });
            setRiderLocationError('');
          },
        );
        if (active) subscription = nextSubscription;
        else nextSubscription.remove();
      } catch (error: any) {
        if (active) {
          setRiderLocationError(error?.message || 'Could not read the rider GPS location.');
        }
      }
    })();

    return () => {
      active = false;
      subscription?.remove();
    };
  }, [account?.role, activeRiderOrderId]);

  const submitAuth = async () => {
    try {
      const isRegistration = authMode === 'register';
      const normalizedEmail = authEmail.trim().toLowerCase();
      if (isRegistration && authName.trim() === '') throw new Error('Enter your full name.');
      if (!normalizedEmail || !normalizedEmail.includes('@')) throw new Error('Enter a valid email address.');
      if (authPassword.length < 8) throw new Error('Password must be at least 8 characters.');
      const payload: Record<string, string> = isRegistration
        ? { name: authName.trim(), email: normalizedEmail, password: authPassword, role: authRole }
        : { email: normalizedEmail, password: authPassword };

      const savedApiUrl = await storage.getItem('cuisines-api-url');
      const authCandidates = Array.from(new Set([
        apiUrl,
        metroApi,
        configuredApi,
        Platform.OS === 'android' ? normalizeApiUrl('http://10.0.2.2/Cuisines/api') : '',
        savedApiUrl ? normalizeApiUrl(savedApiUrl) : '',
        normalizeApiUrl('http://localhost/Cuisines/api'),
      ].filter(Boolean)));

      let response: AxiosResponse | null = null;
      let lastError: any = null;
      for (const candidate of authCandidates) {
        try {
          response = await axios.post(
            `${candidate}/auth/${isRegistration ? 'register' : 'login'}`,
            payload,
            { timeout: 8000 },
          );
          setApiUrl(candidate);
          await storage.setItem('cuisines-api-url', candidate);
          break;
        } catch (error: any) {
          lastError = error;
          if (error?.response) break;
        }
      }
      if (!response) throw lastError || new Error('Could not reach the server.');

      const nextAccount = response.data.data as UserAccount;

      if (isRegistration) {
        const registeredEmail = authEmail.trim().toLowerCase();
        await storage.setItem('cuisines-saved-credentials', JSON.stringify({
          email: registeredEmail,
        }));
        setAccount(null);
        setAuthMode('login');
        setAuthName('');
        setAuthEmail(registeredEmail);
        setAccountOpen(false);
        setShowPassword(false);
        Alert.alert(
          'Registration successful',
          nextAccount.role === 'owner'
            ? 'Your owner account is active. Please sign in with your saved credentials.'
            : 'Please sign in with your saved credentials.',
        );
        return;
      }

      await storage.setItem('cuisines-saved-credentials', JSON.stringify({
        email: authEmail.trim().toLowerCase(),
      }));
      setAccount(nextAccount);
      setAccountOpen(false);
      setAuthPassword('');
      if (nextAccount.role === 'admin') setTab('admin');
      else if (nextAccount.role === 'owner' || nextAccount.role === 'staff') setTab('dashboard');
      else if (nextAccount.role === 'rider') setTab('rider');
      else setTab('discover');
      Alert.alert('Success', `Welcome, ${nextAccount.name}.`);
    } catch (error: any) {
      const serverMessage = error?.response?.data?.message;
      const message = serverMessage === 'Invalid credentials'
        ? 'Email or password is incorrect. Use the email and password entered when the admin account was created; the owner can reset the password if needed.'
        : serverMessage || error?.message || `Could not reach the server at ${apiUrl}.`;
      Alert.alert(authMode === 'register' ? 'Registration error' : 'Login error', message);
    }
  };

  const loadRestaurants = async (search = query, filter = cuisine) => {
    const params: any = {};
    if (search) params.q = search;
    if (filter) params.cuisine = filter;
    const response = await axios.get(`${apiUrl}/restaurants`, { params });
    setRestaurants(response.data.data || []);
  };

  const loadOrders = async () => {
    const response = await axios.get(`${apiUrl}/orders`, account
      ? { headers: { Authorization: `Bearer ${account.token}` } }
      : undefined);
    setOrders(response.data.data || []);
  };

  const openRestaurant = async (restaurant: Restaurant) => {
    setSelected(restaurant);
    const response = await axios.get(`${apiUrl}/restaurants/${restaurant.id}`);
    setItems(response.data.data.items || []);
  };

  const addToCart = (item: Item) => {
    setCart(current => {
      const found = current.find(c => c.item.id === item.id);
      if (found) return current.map(c => c.item.id === item.id ? { ...c, quantity: c.quantity + 1 } : c);
      return [...current, { item, quantity: 1 }];
    });
  };

  const changeQuantity = (itemId: number, delta: number) => {
    setCart(current => current
      .map(c => c.item.id === itemId ? { ...c, quantity: c.quantity + delta } : c)
      .filter(c => c.quantity > 0));
  };

  const cartTotal = useMemo(() => cart.reduce((sum, c) => sum + c.item.price * c.quantity, 0), [cart]);
  const cartCount = useMemo(() => cart.reduce((sum, c) => sum + c.quantity, 0), [cart]);
  const visibleRestaurants = useMemo(() => {
    const copy = [...restaurants];
    if (sortMode === 'rating') return copy.sort((a, b) => b.rating - a.rating);
    if (sortMode === 'distance') return copy.sort((a, b) => parseFloat(a.distance) - parseFloat(b.distance));
    if (sortMode === 'delivery') return copy.sort((a, b) => parseInt(a.delivery_time, 10) - parseInt(b.delivery_time, 10));
    return copy;
  }, [restaurants, sortMode]);
  const deliveryFee = selected?.delivery_fee || (restaurants[0]?.delivery_fee || 0);

  const shareCurrentLocation = async () => {
    try {
      setLocationLoading(true);
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Location permission required', 'Allow location access to share your live delivery position.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      setCustomerLatitude(position.coords.latitude);
      setCustomerLongitude(position.coords.longitude);
      const places = await Location.reverseGeocodeAsync({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      });
      const place = places[0];
      if (place) {
        const formatted = [place.name, place.street, place.district, place.city]
          .filter((value, index, values) => value && values.indexOf(value) === index)
          .join(', ');
        if (formatted) setAddress(formatted);
      }
      Alert.alert('Location shared', 'Your current position will be used for this delivery.');
    } catch {
      Alert.alert('Location unavailable', 'Could not get your current location. Enter the address manually.');
    } finally {
      setLocationLoading(false);
    }
  };

  const placeOrder = async (mobileMoneyConfirmed = false) => {
    if (!cart.length || placingOrder) return;
    const restaurantId = cart[0].item.restaurant_id;
    if (cart.some(c => c.item.restaurant_id !== restaurantId)) {
      Alert.alert('One restaurant at a time', 'Remove items from the other restaurant before placing this order.');
      return;
    }
    if (orderType === 'delivery' && address.trim() === '') {
      Alert.alert('Delivery address required', 'Enter the address for your delivery.');
      return;
    }
    const paymentNumber = payment === 'mobile_money' ? mobileMoneyNumber : phone;
    if (paymentNumber.trim() === '') {
      Alert.alert('Phone number required', 'Enter your phone or mobile money number.');
      return;
    }
    if (payment === 'mobile_money' && !/^(?:0|256)7\d{8}$/.test(paymentNumber.replace(/\s+/g, ''))) {
      Alert.alert('Invalid mobile money number', 'Enter a valid Ugandan MTN or Airtel number.');
      return;
    }
    if (payment === 'mobile_money' && !mobileMoneyConfirmed) {
      Alert.alert(
        'Mobile money is not connected',
        `This app is not connected to ${mobileMoneyNetwork.toUpperCase()} Mobile Money and cannot start or verify a payment. Continuing places the order as unpaid. Pay through your provider separately and ask an administrator to confirm payment in the app. Never share your PIN.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Place order unpaid', onPress: () => { void placeOrder(true); } },
        ],
      );
      return;
    }
    try {
      setPlacingOrder(true);
      const payload = {
        restaurant_id: restaurantId,
        user_id: account?.id || 0,
        items: cart,
        total: cartTotal + (orderType === 'delivery' ? deliveryFee : 0),
        order_type: orderType,
        payment_method: payment === 'mobile_money' ? `${mobileMoneyNetwork}_mobile_money` : payment,
        address: orderType === 'delivery' ? address : '',
        phone: paymentNumber,
        instructions,
        customer_latitude: orderType === 'delivery' ? customerLatitude : null,
        customer_longitude: orderType === 'delivery' ? customerLongitude : null,
      };

      const savedApiUrl = await storage.getItem('cuisines-api-url');
      const orderCandidates = Array.from(new Set([
        apiUrl,
        savedApiUrl ? normalizeApiUrl(savedApiUrl) : '',
        metroApi,
        configuredApi,
        Platform.OS === 'android' ? normalizeApiUrl('http://10.0.2.2/Cuisines/api') : '',
        normalizeApiUrl('http://localhost/Cuisines/api'),
      ].filter(Boolean)));

      let orderCreated = false;
      let lastError: any = null;
      for (const candidate of orderCandidates) {
        try {
          await axios.post(`${candidate}/orders`, payload, { timeout: 8000 });
          await storage.setItem('cuisines-api-url', candidate);
          orderCreated = true;
          break;
        } catch (error: any) {
          lastError = error;
          if (error?.response?.status && error.response.status < 500) break;
        }
      }
      if (!orderCreated) throw lastError || new Error('Could not reach the order server.');

      setCart([]);
      setCartOpen(false);
      await loadOrders();
      setTab('orders');
      Alert.alert(
        'Order placed',
        'The order was saved as unpaid. An administrator must confirm payment before staff can pack it and dispatch can begin.',
      );
    } catch (error: any) {
      Alert.alert('Could not place order', error?.response?.data?.message || 'Please try again.');
    } finally {
      setPlacingOrder(false);
    }
  };

  const toggleFavorite = async (id: number) => {
    const isFavorite = favorites.includes(id);
    setFavorites(current => isFavorite ? current.filter(v => v !== id) : [...current, id]);
    try {
      if (isFavorite) {
        await axios.delete(`${apiUrl}/favorites`, { data: { user_id: 0, restaurant_id: id } });
      } else {
        await axios.post(`${apiUrl}/favorites`, { user_id: 0, restaurant_id: id });
      }
    } catch {
      setFavorites(current => isFavorite ? [...current, id] : current.filter(v => v !== id));
      Alert.alert('Could not update favorites', 'Please try again.');
    }
  };

  const updateOrderStatus = async (id: number, status: string) => {
    try {
      await axios.patch(`${apiUrl}/orders/${id}`, { status }, {
        headers: { Authorization: `Bearer ${account?.token || ''}` },
      });
      await loadOrders();
    } catch (error: any) {
      Alert.alert('Could not update delivery', error?.response?.data?.message || error?.message || 'Please try again.');
    }
  };

  const navigateToDelivery = async (order: Order) => {
    if (account?.role !== 'rider') return;
    if (
      order.order_type !== 'delivery' ||
      ['cancelled', 'rejected', 'delivered'].includes(order.status)
    ) {
      Alert.alert('Delivery unavailable', 'Directions are available only for active delivery orders.');
      return;
    }

    const hasCoordinates =
      order.customer_latitude !== null &&
      order.customer_latitude !== undefined &&
      order.customer_longitude !== null &&
      order.customer_longitude !== undefined &&
      Number.isFinite(Number(order.customer_latitude)) &&
      Number.isFinite(Number(order.customer_longitude));
    const destination = hasCoordinates
      ? `${Number(order.customer_latitude)},${Number(order.customer_longitude)}`
      : order.address?.trim();
    if (!destination) {
      Alert.alert('Customer location unavailable', 'This order has no GPS location or delivery address. Contact the customer before starting delivery.');
      return;
    }

    try {
      if (order.payment_status === 'paid' && order.status === 'ready') {
        await axios.patch(`${apiUrl}/orders/${order.id}`, { status: 'out_for_delivery' }, {
          headers: { Authorization: `Bearer ${account.token}` },
        });
        setOrders(current => current.map(currentOrder => currentOrder.id === order.id
          ? { ...currentOrder, status: 'out_for_delivery' }
          : currentOrder));
      }

      const mapUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=driving`;
      await Linking.openURL(mapUrl);
    } catch (error: any) {
      Alert.alert(
        'Could not open navigation',
        error?.response?.data?.message || error?.message || 'Check that a maps app or browser is available, then try again.',
      );
    }
  };

  const callRiderCustomer = async (order: Order) => {
    const phoneNumber = order.phone?.trim();
    if (!phoneNumber) {
      Alert.alert('Customer phone unavailable', 'There is no customer phone number for this order.');
      return;
    }

    try {
      await Linking.openURL(`tel:${phoneNumber.replace(/[^\d+]/g, '')}`);
    } catch (error: any) {
      Alert.alert('Could not call customer', error?.message || 'Check that calling is available on this device.');
    }
  };

  const updateUserStatus = async (id: number, status: 'active' | 'suspended') => {
    const target = users.find(user => Number(user.id) === id);
    if (account?.role !== 'admin') {
      Alert.alert('Admin access required', 'Only an administrator can update user status.');
      return;
    }
    if (target?.role === 'owner') {
      Alert.alert('Owner account protected', 'Admin accounts cannot approve or reject owner accounts.');
      return;
    }
    if (account?.id === id && status === 'suspended') {
      Alert.alert('Cannot suspend your own account', 'Ask another administrator to suspend this account.');
      return;
    }

    try {
      await axios.post(`${apiUrl}/users/${id}/status`, null, {
        params: { status },
        headers: { Authorization: `Bearer ${account.token}` },
      });
      setUsers(current => current.map(user => user.id === id ? { ...user, status } : user));
      Alert.alert('User updated', status === 'active' ? 'Account approved.' : 'Account rejected.');
    } catch (error: any) {
      Alert.alert('Could not update user', error?.response?.data?.message || error?.message || 'Please try again.');
    }
  };

  const deleteApprovedUser = async (id: number) => {
    const target = users.find(user => Number(user.id) === id);
    if (account?.role !== 'admin') {
      Alert.alert('Admin access required', 'Only an administrator can delete a user.');
      return;
    }
    if (!target || target.status !== 'active') {
      Alert.alert('Approved user required', 'Only approved users can be deleted.');
      return;
    }
    if (target.role === 'owner') {
      Alert.alert('Owner account protected', 'An administrator cannot delete the owner account.');
      return;
    }
    if (Number(account.id) === id) {
      Alert.alert('Cannot delete your own account', 'Ask another administrator to delete this account.');
      return;
    }

    setDeletingUserId(id);
    try {
      await axios.delete(`${apiUrl}/users/${id}`, {
        headers: { Authorization: `Bearer ${account.token}` },
      });
      setUsers(current => current.filter(user => Number(user.id) !== id));
      setOrders(current => current.map(order => Number(order.user_id) === id
        ? { ...order, user_id: undefined, customer_name: null }
        : order));
      Alert.alert('User deleted', `${target.name}'s account was deleted. Existing orders are retained.`);
    } catch (error: any) {
      Alert.alert('Could not delete user', error?.response?.data?.message || error?.message || 'Please try again.');
    } finally {
      setDeletingUserId(null);
    }
  };

  const confirmDeleteApprovedUser = (user: { id: number; name: string }) => {
    Alert.alert(
      'Delete approved user?',
      `Delete ${user.name}'s account? They will no longer be able to sign in. Existing orders are retained.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => { void deleteApprovedUser(user.id); } },
      ],
    );
  };

  const updateOrderPaymentStatus = async (id: number, paymentStatus: 'unpaid' | 'paid' | 'refunded') => {
    try {
      await axios.patch(`${apiUrl}/orders/${id}/payment`, { payment_status: paymentStatus }, {
        headers: { Authorization: `Bearer ${account?.token || ''}` },
      });
      setOrders(current => current.map(order => order.id === id
        ? { ...order, payment_status: paymentStatus, payment_updated_at: new Date().toISOString() }
        : order));
    } catch (error: any) {
      Alert.alert('Could not update payment', error?.response?.data?.message || error?.message || 'Please try again.');
    }
  };

  const createAdminAccount = async () => {
    if (account?.role !== 'owner') {
      Alert.alert('Owner access required', 'Only the owner can create an admin account.');
      return;
    }
    if (!newAdminName.trim() || !newAdminEmail.trim() || newAdminPassword.length < 8) {
      Alert.alert('Check account details', 'Enter a name, valid email address, and password with at least 8 characters.');
      return;
    }

    try {
      setCreatingAdmin(true);
      const response = await axios.post<{ data: UserAccount }>(`${apiUrl}/admin/users`, {
        name: newAdminName.trim(),
        email: newAdminEmail.trim(),
        password: newAdminPassword,
      }, {
        headers: { Authorization: `Bearer ${account.token}` },
        timeout: 15000,
      });
      const newAdminAccount = response.data.data;
      setUsers(current => [...current, newAdminAccount]);
      const adminEmail = newAdminAccount.email.trim().toLowerCase();
      setAuthEmail(adminEmail);
      let savedAdminEmail = true;
      try {
        await storage.setItem('cuisines-saved-credentials', JSON.stringify({ email: adminEmail }));
      } catch {
        savedAdminEmail = false;
      }
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminPassword('');
      setShowNewAdminPassword(false);
      setAccount(newAdminAccount);
      setTab('admin');
      setAccountOpen(false);
      Alert.alert(
        'Admin account created',
        savedAdminEmail
          ? `You are now signed in as ${adminEmail}. Use the password you entered when creating this account to sign in again.`
          : `You are now signed in as ${adminEmail}, but this device could not save the email for the next sign-in.`,
      );
    } catch (error: any) {
      const message = error?.response?.status === 401
        ? 'Your owner session needs refreshing. Sign out and sign in again, then retry.'
        : error?.response?.data?.message || error?.message || 'Please try again.';
      Alert.alert('Could not create admin account', message);
    } finally {
      setCreatingAdmin(false);
    }
  };

  const createStaffAccount = async () => {
    if (account?.role !== 'owner') {
      Alert.alert('Owner access required', 'Only the owner can create a staff account.');
      return;
    }
    const email = newStaffEmail.trim().toLowerCase();
    if (!newStaffName.trim() || !email.includes('@') || newStaffPassword.length < 8) {
      Alert.alert('Check account details', 'Enter a name, valid email address, and password with at least 8 characters.');
      return;
    }

    try {
      setCreatingStaff(true);
      const response = await axios.post<{ data: Omit<UserAccount, 'token'> }>(`${apiUrl}/owner/staff`, {
        name: newStaffName.trim(),
        email,
        password: newStaffPassword,
        staff_role: newStaffRole,
      }, {
        headers: { Authorization: `Bearer ${account.token}` },
        timeout: 15000,
      });
      setUsers(current => [...current, response.data.data]);
      setNewStaffName('');
      setNewStaffEmail('');
      setNewStaffPassword('');
      Alert.alert('Staff account created', `${response.data.data.name} can now sign in with the email and password you provided.`);
    } catch (error: any) {
      Alert.alert('Could not create staff account', error?.response?.data?.message || error?.message || 'Please try again.');
    } finally {
      setCreatingStaff(false);
    }
  };

  const resetUserPassword = async () => {
    if (account?.role !== 'owner') {
      Alert.alert('Owner access required', 'Only the owner can reset passwords for other accounts.');
      return;
    }
    const email = resetPasswordEmail.trim().toLowerCase();
    if (!email.includes('@')) {
      Alert.alert('Check user email', 'Enter the email address of the account to reset.');
      return;
    }
    if (resetPasswordValue.length < 8) {
      Alert.alert('Check new password', 'Use at least 8 characters.');
      return;
    }
    if (resetPasswordValue !== confirmResetPassword) {
      Alert.alert('Passwords do not match', 'Enter the same new password in both fields.');
      return;
    }

    try {
      setResettingPassword(true);
      const response = await axios.patch<{ data: { email: string; sessions_revoked: number } }>(
        `${apiUrl}/owner/users/password`,
        { email, new_password: resetPasswordValue },
        {
          headers: { Authorization: `Bearer ${account.token}` },
          timeout: 15000,
        },
      );
      setResetPasswordEmail('');
      setResetPasswordValue('');
      setConfirmResetPassword('');
      setShowResetPassword(false);
      Alert.alert(
        'Password reset',
        `${response.data.data.email} can now sign in with the new password. Their existing sessions have been signed out.`,
      );
    } catch (error: any) {
      Alert.alert('Could not reset password', error?.response?.data?.message || error?.message || 'Please try again.');
    } finally {
      setResettingPassword(false);
    }
  };

  const editProfile = () => {
    if (!account) return;
    setProfileName(account.name);
    setProfileEmail(account.email);
    setProfilePhone(account.phone || '');
    setProfileEditing(true);
  };

  const saveProfile = async () => {
    if (!account) return;
    const name = profileName.trim();
    const email = profileEmail.trim().toLowerCase();
    if (!name || !email.includes('@')) {
      Alert.alert('Check profile details', 'Enter a name and valid email address.');
      return;
    }

    try {
      setSavingProfile(true);
      const response = await axios.patch<{ data: Omit<UserAccount, 'token'> }>(`${apiUrl}/account/profile`, {
        name,
        email,
        phone: profilePhone.trim(),
      }, {
        headers: { Authorization: `Bearer ${account.token}` },
        timeout: 15000,
      });
      const updatedAccount: UserAccount = { ...account, ...response.data.data, token: account.token };
      let savedEmailFailed = false;
      try {
        await storage.setItem('cuisines-saved-credentials', JSON.stringify({ email }));
      } catch {
        savedEmailFailed = true;
      }
      setAccount(updatedAccount);
      setUsers(current => current.map(user => user.id === account.id ? { ...user, ...response.data.data } : user));
      setAuthEmail(email);
      setProfileEditing(false);
      Alert.alert(
        'Profile updated',
        savedEmailFailed
          ? 'Your details were saved, but this device could not save the updated sign-in email. You may need to enter it next time.'
          : 'Your account details have been saved.',
      );
    } catch (error: any) {
      Alert.alert('Could not update profile', error?.response?.data?.message || error?.message || 'Please try again.');
    } finally {
      setSavingProfile(false);
    }
  };

  const favoriteRestaurants = restaurants.filter(r => favorites.includes(r.id));
  const filteredOrders = tab === 'orders' ? orders : orders;
  const customerAccounts = users.filter(user => user.role === 'customer');
  const paidStaffOrders = orders.filter(order =>
    order.payment_status === 'paid' && !['cancelled', 'rejected'].includes(order.status),
  );
  const staffOrdersToPack = paidStaffOrders.filter(order => ['received', 'preparing'].includes(order.status));
  const staffOrdersReady = paidStaffOrders.filter(order => order.status === 'ready');
  const riderQueueOrders = orders.filter(order =>
    order.order_type === 'delivery' && !['cancelled', 'rejected', 'delivered'].includes(order.status),
  );
  const riderDeliveries = paidStaffOrders.filter(order =>
    order.order_type === 'delivery' && ['ready', 'out_for_delivery'].includes(order.status),
  );
  const activeRiderDelivery = activeRiderOrderId === null
    ? undefined
    : orders.find(order => order.id === activeRiderOrderId);
  const activeRiderCustomerPosition = activeRiderDelivery &&
    activeRiderDelivery.customer_latitude !== null &&
    activeRiderDelivery.customer_latitude !== undefined &&
    activeRiderDelivery.customer_longitude !== null &&
    activeRiderDelivery.customer_longitude !== undefined &&
    Number.isFinite(Number(activeRiderDelivery.customer_latitude)) &&
    Number.isFinite(Number(activeRiderDelivery.customer_longitude))
    ? {
      latitude: Number(activeRiderDelivery.customer_latitude),
      longitude: Number(activeRiderDelivery.customer_longitude),
    }
    : null;
  const riderToCustomerDistance = riderPosition && activeRiderCustomerPosition
    ? distanceBetweenCoordinates(riderPosition, activeRiderCustomerPosition)
    : null;
  const renderStaffOrder = (order: Order, nextStatus?: 'preparing' | 'ready') => (
    <View key={order.id} style={styles.manageOrder}>
      <Text style={styles.manageName}>Order #{order.id} · {order.restaurant_name}</Text>
      <Text style={styles.meta}>
        {order.customer_name || 'Customer'} · {order.order_type} · {money(order.total)}
      </Text>
      <Text style={styles.meta}>Paid · {order.status.replaceAll('_', ' ')}</Text>
      {order.address ? <Text style={styles.meta}>Delivery address: {order.address}</Text> : null}
      {order.phone ? <Text style={styles.meta}>Customer phone: {order.phone}</Text> : null}
      <View style={styles.customerItems}>
        {(order.items || []).map((item, index) => (
          <Text key={`${order.id}-${item.id}-${index}`} style={styles.meta}>
            {item.name} × {item.quantity}
          </Text>
        ))}
      </View>
      {nextStatus && (
        <Pressable onPress={() => void updateOrderStatus(order.id, nextStatus)} style={styles.statusButton}>
          <Text style={styles.statusButtonText}>
            {nextStatus === 'preparing' ? 'Start packing' : 'Packed - ready for rider'}
          </Text>
        </Pressable>
      )}
    </View>
  );
  const businessReport = useMemo(() => {
    const restaurantsByName = new Map<string, { orders: number; value: number }>();
    const paymentMethods = new Map<string, { orders: number; value: number }>();
    const orderStatuses = new Map<string, number>();
    let orderValue = 0;
    let paid = 0;
    let unpaid = 0;
    let refunded = 0;

    for (const order of orders) {
      const total = Number(order.total) || 0;
      const paymentStatus = order.payment_status || 'unverified';
      orderValue += total;
      if (paymentStatus === 'paid') paid += total;
      else if (paymentStatus === 'refunded') refunded += total;
      else if (!['cancelled', 'rejected'].includes(order.status)) unpaid += total;

      const restaurant = restaurantsByName.get(order.restaurant_name) || { orders: 0, value: 0 };
      restaurant.orders += 1;
      restaurant.value += total;
      restaurantsByName.set(order.restaurant_name, restaurant);

      const methodName = order.payment_method || 'unknown';
      const method = paymentMethods.get(methodName) || { orders: 0, value: 0 };
      method.orders += 1;
      method.value += total;
      paymentMethods.set(methodName, method);

      orderStatuses.set(order.status, (orderStatuses.get(order.status) || 0) + 1);
    }

    return {
      orderValue,
      paid,
      unpaid,
      refunded,
      restaurants: Array.from(restaurantsByName, ([name, totals]) => ({ name, ...totals }))
        .sort((a, b) => b.value - a.value),
      paymentMethods: Array.from(paymentMethods, ([name, totals]) => ({ name, ...totals }))
        .sort((a, b) => b.value - a.value),
      orderStatuses: Array.from(orderStatuses, ([status, count]) => ({ status, count }))
        .sort((a, b) => b.count - a.count),
    };
  }, [orders]);
  const businessReportsPanel = (
    <>
      <Text style={styles.sectionTitle}>Business reports</Text>
      <View style={styles.metrics}>
        <View style={styles.metric}><Text style={styles.metricLabel}>Orders</Text><Text style={styles.metricValue}>{orders.length}</Text></View>
        <View style={styles.metric}><Text style={styles.metricLabel}>Customers</Text><Text style={styles.metricValue}>{customerAccounts.length}</Text></View>
      </View>
      <View style={styles.metrics}>
        <View style={styles.metric}><Text style={styles.metricLabel}>Order value</Text><Text style={styles.metricValue}>{money(businessReport.orderValue)}</Text></View>
        <View style={styles.metric}><Text style={styles.metricLabel}>Marked paid</Text><Text style={styles.metricValue}>{money(businessReport.paid)}</Text></View>
      </View>
      <View style={styles.metrics}>
        <View style={styles.metric}><Text style={styles.metricLabel}>Unpaid / unverified</Text><Text style={styles.metricValue}>{money(businessReport.unpaid)}</Text></View>
        <View style={styles.metric}><Text style={styles.metricLabel}>Refunded</Text><Text style={styles.metricValue}>{money(businessReport.refunded)}</Text></View>
      </View>
      <Text style={styles.sectionTitle}>Orders by status</Text>
      {businessReport.orderStatuses.length === 0
        ? <Text style={styles.emptyText}>No order data yet.</Text>
        : businessReport.orderStatuses.map(item => (
          <View key={item.status} style={styles.reportRow}>
            <Text style={styles.topName}>{item.status.replaceAll('_', ' ')}</Text>
            <Text style={styles.meta}>{item.count} order(s)</Text>
          </View>
        ))}
      <Text style={styles.sectionTitle}>Order value by selected payment method</Text>
      {businessReport.paymentMethods.length === 0
        ? <Text style={styles.emptyText}>No payment methods recorded yet.</Text>
        : businessReport.paymentMethods.map(item => (
          <View key={item.name} style={styles.reportRow}>
            <Text style={styles.topName}>{item.name.replaceAll('_', ' ')}</Text>
            <Text style={styles.meta}>{item.orders} order(s) · {money(item.value)}</Text>
          </View>
        ))}
      <Text style={styles.sectionTitle}>Cuisines</Text>
      {businessReport.restaurants.slice(0, 5).map(item => (
        <View key={item.name} style={styles.reportRow}>
          <Text style={styles.topName}>{item.name}</Text>
          <Text style={styles.meta}>{item.orders} order(s) · {money(item.value)}</Text>
        </View>
      ))}
    </>
  );
  const createAdminPanel = (
    <>
      <Text style={styles.sectionTitle}>Create admin account</Text>
      <TextInput
        value={newAdminName}
        onChangeText={setNewAdminName}
        placeholder="Administrator name"
        style={styles.input}
      />
      <TextInput
        value={newAdminEmail}
        onChangeText={setNewAdminEmail}
        placeholder="Administrator email"
        autoCapitalize="none"
        keyboardType="email-address"
        style={styles.input}
      />
      <View style={styles.passwordRow}>
        <TextInput
          value={newAdminPassword}
          onChangeText={setNewAdminPassword}
          placeholder="Temporary password (8+ characters)"
          secureTextEntry={!showNewAdminPassword}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.passwordInput}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={showNewAdminPassword ? 'Hide admin password' : 'Show admin password'}
          onPress={() => setShowNewAdminPassword(current => !current)}
          style={styles.passwordToggle}
        >
          <Text style={styles.passwordToggleText}>{showNewAdminPassword ? 'Hide' : 'Show'}</Text>
        </Pressable>
      </View>
      <Pressable
        disabled={creatingAdmin}
        onPress={() => void createAdminAccount()}
        style={[styles.placeOrder, creatingAdmin && styles.disabledButton]}
      >
        <Text style={styles.placeOrderText}>{creatingAdmin ? 'Creating admin…' : 'Create admin account'}</Text>
      </Pressable>
    </>
  );
  const createStaffPanel = (
    <>
      <Text style={styles.sectionTitle}>Create staff account</Text>
      <TextInput
        value={newStaffName}
        onChangeText={setNewStaffName}
        placeholder="Staff member name"
        style={styles.input}
      />
      <TextInput
        value={newStaffEmail}
        onChangeText={setNewStaffEmail}
        placeholder="Staff member email"
        autoCapitalize="none"
        keyboardType="email-address"
        style={styles.input}
      />
      <TextInput
        value={newStaffPassword}
        onChangeText={setNewStaffPassword}
        placeholder="Temporary password (8+ characters)"
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
      <View style={styles.roleRow}>
        {['manager', 'kitchen', 'cashier'].map(role => (
          <Pressable key={role} onPress={() => setNewStaffRole(role)} style={[styles.roleChip, newStaffRole === role && styles.roleChipActive]}>
            <Text style={[styles.roleChipText, newStaffRole === role && styles.roleChipTextActive]}>{role}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        disabled={creatingStaff}
        onPress={() => void createStaffAccount()}
        style={[styles.placeOrder, creatingStaff && styles.disabledButton]}
      >
        <Text style={styles.placeOrderText}>{creatingStaff ? 'Creating staff…' : 'Create staff account'}</Text>
      </Pressable>
    </>
  );
  const resetUserPasswordPanel = (
    <>
      <Text style={styles.sectionTitle}>Reset user password</Text>
      <TextInput
        value={resetPasswordEmail}
        onChangeText={setResetPasswordEmail}
        placeholder="User email address"
        autoCapitalize="none"
        keyboardType="email-address"
        style={styles.input}
      />
      <View style={styles.passwordRow}>
        <TextInput
          value={resetPasswordValue}
          onChangeText={setResetPasswordValue}
          placeholder="New password (8+ characters)"
          secureTextEntry={!showResetPassword}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.passwordInput}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={showResetPassword ? 'Hide new password' : 'Show new password'}
          onPress={() => setShowResetPassword(current => !current)}
          style={styles.passwordToggle}
        >
          <Text style={styles.passwordToggleText}>{showResetPassword ? 'Hide' : 'Show'}</Text>
        </Pressable>
      </View>
      <TextInput
        value={confirmResetPassword}
        onChangeText={setConfirmResetPassword}
        placeholder="Confirm new password"
        secureTextEntry={!showResetPassword}
        autoCapitalize="none"
        autoCorrect={false}
        style={styles.input}
      />
      <Pressable
        disabled={resettingPassword}
        onPress={() => void resetUserPassword()}
        style={[styles.placeOrder, resettingPassword && styles.disabledButton]}
      >
        <Text style={styles.placeOrderText}>{resettingPassword ? 'Resetting password…' : 'Reset password'}</Text>
      </Pressable>
    </>
  );
  const platformManagement = [
    {
      title: 'Rider management',
      detail: `${users.filter(user => user.role === 'rider' && user.status === 'pending').length} pending · ${users.filter(user => user.role === 'rider' && user.status === 'active').length} active`,
      value: `${users.filter(user => user.role === 'rider').length}`,
    },
    {
      title: 'Fees & commissions',
      detail: `Platform commission · ${analytics?.revenue ? money(Math.round(analytics.revenue * 0.1)) : 'UGX 0'} estimated`,
      value: '10%',
    },
    {
      title: 'Platform analytics',
      detail: `${analytics?.orders || orders.length} orders · ${money(analytics?.revenue || 0)} revenue`,
      value: `${analytics?.users || users.length} users`,
    },
  ];

  const renderForgotPasswordLink = () => authMode === 'login' ? (
    <Pressable
      accessibilityRole="button"
      onPress={() => Alert.alert(
        'Forgot password?',
        'Only the owner can set new passwords. Contact the owner to request a reset from Business Reports. If you are the owner and are locked out, contact your app administrator.',
      )}
      style={{ alignSelf: 'flex-end', paddingVertical: 8 }}
    >
      <Text style={styles.passwordToggleText}>Forgot password?</Text>
    </Pressable>
  ) : null;

  const bottomTabs = (
    <View style={styles.bottomBar}>
      {[
        ['discover', 'Discover'],
        ['favorites', 'Favorites'],
        ['orders', 'Orders'],
        ['dashboard', 'Dashboard'],
      ].map(([key, label]) => (
        <Pressable key={key} style={styles.tabButton} onPress={() => setTab(key as any)}>
          <Text style={[styles.tabIcon, tab === key && styles.tabActive]}>{key === 'discover' ? '⌂' : key === 'favorites' ? '♥' : key === 'orders' ? '▣' : '◎'}</Text>
          <Text style={[styles.tabText, tab === key && styles.tabActive]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );

  return (
    <SafeAreaProvider>
    <SafeAreaView style={styles.page}>
      {!authReady ? (
        <View style={styles.authLoading}>
          <Text style={styles.brand}>Cuisines</Text>
          <Text style={styles.centerText}>Loading…</Text>
        </View>
      ) : !account ? (
        <ScrollView contentContainerStyle={styles.authPage} keyboardShouldPersistTaps="handled">
          <Text style={styles.brandEyebrow}>Welcome to Cuisines</Text>
          <Text style={styles.authTitle}>{authMode === 'login' ? 'Sign in' : 'Create account'}</Text>
          <View style={styles.segment}>
            {(['login', 'register'] as const).map(mode => (
              <Pressable key={mode} onPress={() => setAuthMode(mode)} style={[styles.segmentButton, authMode === mode && styles.segmentActive]}>
                <Text style={[styles.segmentText, authMode === mode && styles.segmentTextActive]}>{mode}</Text>
              </Pressable>
            ))}
          </View>
          {authMode === 'register' && <TextInput value={authName} onChangeText={setAuthName} placeholder="Full name" style={styles.input} />}
          <TextInput value={authEmail} onChangeText={setAuthEmail} placeholder="Email address" autoCapitalize="none" keyboardType="email-address" style={styles.input} />
          <View style={styles.passwordRow}>
            <TextInput
              value={authPassword}
              onChangeText={setAuthPassword}
              placeholder="Password (8+ characters)"
              secureTextEntry={!showPassword}
              style={styles.passwordInput}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              onPress={() => setShowPassword(current => !current)}
              style={styles.passwordToggle}
            >
              <Text style={styles.passwordToggleText}>{showPassword ? 'Hide' : 'Show'}</Text>
            </Pressable>
          </View>
          {authMode === 'register' && (
            <>
              <Text style={styles.sectionTitle}>Account role</Text>
              <View style={styles.roleRow}>
                {(['customer', 'owner', 'rider'] as const).map(role => (
                  <Pressable key={role} onPress={() => setAuthRole(role)} style={[styles.roleChip, authRole === role && styles.roleChipActive]}>
                    <Text style={[styles.roleChipText, authRole === role && styles.roleChipTextActive]}>{role}</Text>
                  </Pressable>
                ))}
              </View>
            </>
          )}
          <Pressable style={styles.placeOrder} onPress={submitAuth}>
            <Text style={styles.placeOrderText}>{authMode === 'login' ? 'Sign in' : 'Create account'}</Text>
          </Pressable>
          {renderForgotPasswordLink()}
        </ScrollView>
      ) : (
      <>
      <StatusBar style="dark" />
      {tab !== 'dashboard' && tab !== 'admin' && (
        <View style={styles.header}>
          <View>
            <Text style={styles.brandEyebrow}>Good afternoon</Text>
            <Text style={styles.brand}>Cuisines <Text style={styles.brandDot}>●</Text></Text>
          </View>
          <Pressable style={styles.avatar} onPress={() => setAccountOpen(true)}>
            <Text style={styles.avatarText}>{account ? account.name.slice(0, 2).toUpperCase() : 'UG'}</Text>
          </Pressable>
        </View>
      )}

      {tab === 'discover' && (
        <View style={{ flex: 1 }}>
          <View style={styles.searchRow}>
            <TextInput value={query} onChangeText={setQuery} onSubmitEditing={() => loadRestaurants()} placeholder="Search restaurants or dishes" style={styles.search} />
            <Pressable style={styles.searchButton} onPress={() => loadRestaurants()}><Text style={styles.searchButtonText}>Search</Text></Pressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {['', 'Gulu', 'Italian', 'Indian'].map(v => (
              <Pressable key={v} onPress={() => { setCuisine(v); loadRestaurants(query, v); }} style={[styles.chip, cuisine === v && styles.chipActive]}>
                <Text style={[styles.chipText, cuisine === v && styles.chipTextActive]}>{v || 'All'}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {([
              ['all', 'All'],
              ['rating', 'Top rated'],
              ['distance', 'Nearest'],
              ['delivery', 'Fastest'],
            ] as const).map(([value, label]) => (
              <Pressable key={value} onPress={() => setSortMode(value)} style={[styles.filterChip, sortMode === value && styles.chipActive]}>
                <Text style={[styles.chipText, sortMode === value && styles.chipTextActive]}>{label}</Text>
              </Pressable>
            ))}
          </ScrollView>
          {loading ? <Text style={styles.centerText}>Loading restaurants…</Text> : (
            <FlatList
              data={visibleRestaurants}
              keyExtractor={r => String(r.id)}
              contentContainerStyle={styles.list}
              renderItem={({ item }) => (
                <Pressable style={styles.restaurantCard} onPress={() => openRestaurant(item)}>
                  <Image source={{ uri: safeImageUri(item.image) }} style={styles.restaurantImage} />
                  <Pressable style={styles.favoriteButton} onPress={() => toggleFavorite(item.id)}><Text style={{ color: favorites.includes(item.id) ? '#f06a44' : '#333', fontSize: 20 }}>{favorites.includes(item.id) ? '♥' : '♡'}</Text></Pressable>
                  <View style={styles.restaurantInfo}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.restaurantName}>{item.name}</Text>
                      <Text style={styles.meta}>{item.cuisine} · ★ {item.rating} · {item.distance}</Text>
                    </View>
                    <Text style={styles.deliveryTime}>{item.delivery_time}</Text>
                  </View>
                </Pressable>
              )}
            />
          )}
        </View>
      )}

      {tab === 'favorites' && (
        <ScrollView contentContainerStyle={styles.list}>
          <Text style={styles.screenTitle}>Your favorites</Text>
          {favoriteRestaurants.length === 0 ? <Text style={styles.emptyText}>Tap the heart on a restaurant to save it here.</Text> : favoriteRestaurants.map(r => (
            <Pressable key={r.id} style={styles.restaurantCard} onPress={() => openRestaurant(r)}>
              <Image source={{ uri: safeImageUri(r.image) }} style={styles.restaurantImage} />
              <View style={styles.restaurantInfo}><Text style={styles.restaurantName}>{r.name}</Text><Text style={styles.meta}>★ {r.rating} · {r.delivery_time}</Text></View>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {tab === 'orders' && (
        <ScrollView contentContainerStyle={styles.list}>
          <Text style={styles.screenTitle}>My orders</Text>
          {filteredOrders.length === 0 ? <Text style={styles.emptyText}>No orders yet. Your order history will appear here.</Text> : filteredOrders.map(order => (
            <View key={order.id} style={styles.orderCard}>
              <View style={styles.orderTop}>
                <View><Text style={styles.restaurantName}>{order.restaurant_name}</Text><Text style={styles.meta}>Order #{order.id} · {order.order_type}</Text></View>
                <Text style={styles.status}>{order.status.replaceAll('_', ' ')}</Text>
              </View>
              <View style={styles.progressTrack}>{['received','preparing','ready','delivered'].map((s, i) => <View key={s} style={[styles.progressDot, i <= ['received','preparing','ready','out_for_delivery','delivered'].indexOf(order.status) && styles.progressDotActive]} />)}</View>
              <Text style={styles.orderTotal}>Total <Text style={{ fontWeight: '800' }}>{money(order.total)}</Text></Text>
            </View>
          ))}
        </ScrollView>
      )}

      {tab === 'dashboard' && account?.role === 'owner' && (
        <View style={{ flex: 1 }}>
          <View style={styles.dashboardHeader}>
            <View><Text style={styles.brandEyebrow}>Restaurant owner</Text><Text style={styles.brand}>Business Reports</Text></View>
            <Pressable onPress={() => setAccountOpen(true)}><Text style={styles.adminLink}>Account</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.dashboard}>
            {businessReportsPanel}
            {createAdminPanel}
            {createStaffPanel}
            {resetUserPasswordPanel}
          </ScrollView>
        </View>
      )}

      {tab === 'dashboard' && account?.role === 'staff' && (
        <View style={{ flex: 1 }}>
          <View style={styles.dashboardHeader}>
            <View><Text style={styles.brandEyebrow}>Restaurant staff</Text><Text style={styles.brand}>Paid order queue</Text></View>
            <Pressable onPress={() => setAccountOpen(true)}><Text style={styles.adminLink}>Account</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.dashboard}>
            {staffQueueError ? <Text style={styles.emptyText}>{staffQueueError}</Text> : null}
            <Text style={styles.sectionTitle}>Paid orders to pack ({staffOrdersToPack.length})</Text>
            {staffOrdersToPack.length === 0
              ? <Text style={styles.emptyText}>No paid orders are waiting to be packed.</Text>
              : staffOrdersToPack.map(order => renderStaffOrder(
                order,
                order.status === 'received' ? 'preparing' : 'ready',
              ))}
            <Text style={styles.sectionTitle}>Packed and ready ({staffOrdersReady.length})</Text>
            {staffOrdersReady.length === 0
              ? <Text style={styles.emptyText}>Packed orders ready for pickup or the rider will appear here.</Text>
              : staffOrdersReady.map(order => renderStaffOrder(order))}
          </ScrollView>
        </View>
      )}

      {tab === 'dashboard' && account?.role === 'admin' && (
        <View style={{ flex: 1 }}>
          <View style={styles.dashboardHeader}>
            <View><Text style={styles.brandEyebrow}>Restaurant owner</Text><Text style={styles.brand}>Kitchen</Text></View>
            {account?.role === 'admin' && <Pressable onPress={() => setTab('admin')}><Text style={styles.adminLink}>Admin</Text></Pressable>}
          </View>
          <ScrollView contentContainerStyle={styles.dashboard}>
            <View style={styles.metrics}>
              <View style={styles.metric}><Text style={styles.metricLabel}>Revenue</Text><Text style={styles.metricValue}>{money(analytics?.revenue || 0)}</Text></View>
              <View style={styles.metric}><Text style={styles.metricLabel}>Orders</Text><Text style={styles.metricValue}>{analytics?.orders || 0}</Text></View>
              <View style={styles.metric}><Text style={styles.metricLabel}>Restaurants</Text><Text style={styles.metricValue}>{analytics?.restaurants || 0}</Text></View>
            </View>
            <Text style={styles.sectionTitle}>Active orders</Text>
            {orders.map(order => (
              <View key={order.id} style={styles.manageOrder}>
                <View style={{ flex: 1 }}><Text style={styles.manageName}>#{order.id} · {order.restaurant_name}</Text><Text style={styles.meta}>{order.status} · {money(order.total)}</Text></View>
                <ScrollView horizontal>
                  {['preparing','ready','out_for_delivery','delivered','cancelled'].map(status => (
                    <Pressable key={status} onPress={() => updateOrderStatus(order.id, status)} style={styles.statusButton}><Text style={styles.statusButtonText}>{status.replaceAll('_',' ')}</Text></Pressable>
                  ))}
                </ScrollView>
              </View>
            ))}
            <Text style={styles.sectionTitle}>Top Dishes</Text>
            {(analytics?.top || []).map((r: any) => (
              <View key={r.name} style={styles.topRow}><Text style={styles.topName}>{r.name}</Text><Text style={styles.meta}>{r.orders} orders · {money(r.revenue)}</Text></View>
            ))}
            <Text style={styles.sectionTitle}>Restaurant management</Text>
            {[
              ['Menu', 'Add, edit, price and mark dishes sold out'],
              ['Hours & zones', 'Set business hours and delivery coverage'],
              ['Promotions', 'Discounts, combos and happy-hour offers'],
              ['Customers', 'Best-sellers, peak hours and repeat customers'],
              ['Reviews', 'Manage feedback and respond to customers'],
              ['Payouts', 'View earnings and payout reports'],
              ['Staff', 'Manager, kitchen and cashier accounts'],
              ['Operations', 'Printer and kitchen display integration'],
            ].map(([title, detail]) => (
              <Pressable key={title} onPress={() => Alert.alert(title, detail)} style={styles.featureRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.topName}>{title}</Text>
                  <Text style={styles.meta}>{detail}</Text>
                </View>
                <Text style={styles.featureArrow}>›</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      {tab === 'admin' && account?.role === 'admin' && (
        <View style={{ flex: 1 }}>
          <View style={styles.dashboardHeader}>
            <View><Text style={styles.brandEyebrow}>Platform owner</Text><Text style={styles.brand}>Admin panel</Text></View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => setAccountOpen(true)}><Text style={styles.adminLink}>Account</Text></Pressable>
            </View>
          </View>
          <ScrollView contentContainerStyle={styles.dashboard}>
            <View style={styles.metrics}>
              <View style={styles.metric}><Text style={styles.metricLabel}>Users</Text><Text style={styles.metricValue}>{analytics?.users || users.length}</Text></View>
              <View style={styles.metric}><Text style={styles.metricLabel}>Restaurants</Text><Text style={styles.metricValue}>{analytics?.restaurants || 0}</Text></View>
              <View style={styles.metric}><Text style={styles.metricLabel}>Commission</Text><Text style={styles.metricValue}>10%</Text></View>
            </View>
            {businessReportsPanel}
            <Text style={styles.sectionTitle}>User management</Text>
            {users.map(u => (
              <View key={u.id} style={styles.topRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.topName}>{u.name}</Text>
                  <Text style={styles.meta}>{u.email}</Text>
                  <Text style={styles.meta}>{u.role} · {u.status}</Text>
                </View>
                {u.role !== 'owner' && (
                  <View style={styles.userActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ disabled: u.status === 'active' }}
                      disabled={u.status === 'active'}
                      onPress={() => updateUserStatus(u.id, 'active')}
                      style={[
                        styles.userActionButton,
                        u.status === 'active' && styles.userActionButtonActive,
                        u.status === 'active' && styles.userActionButtonDisabled,
                      ]}
                    >
                      <Text style={styles.userActionText}>{u.status === 'active' ? 'Approved' : 'Approve'}</Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => updateUserStatus(u.id, 'suspended')}
                      style={[styles.userActionButton, u.status === 'suspended' && styles.userActionButtonReject]}
                    >
                      <Text style={styles.userActionText}>Reject</Text>
                    </Pressable>
                    {u.status === 'active' && Number(u.id) !== Number(account.id) && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Delete approved user ${u.name}`}
                        disabled={deletingUserId !== null}
                        onPress={() => confirmDeleteApprovedUser({ id: Number(u.id), name: u.name })}
                        style={[styles.userActionButton, styles.userActionButtonReject]}
                      >
                        <Text style={styles.userActionText}>{deletingUserId === Number(u.id) ? 'Deleting…' : 'Delete'}</Text>
                      </Pressable>
                    )}
                  </View>
                )}
              </View>
            ))}
            {users.length === 0 && <Text style={styles.emptyText}>No registered users yet.</Text>}
            <Text style={styles.sectionTitle}>Customers, orders & payments</Text>
            {customerAccounts.length === 0
              ? <Text style={styles.emptyText}>No registered customers yet.</Text>
              : customerAccounts.map(customer => {
                const customerOrders = orders.filter(order => Number(order.user_id) === Number(customer.id));
                const customerOrderValue = customerOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);
                const customerPaid = customerOrders
                  .filter(order => order.payment_status === 'paid')
                  .reduce((sum, order) => sum + Number(order.total || 0), 0);
                const isExpanded = expandedCustomerId === customer.id;

                return (
                  <View key={customer.id} style={styles.customerCard}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setExpandedCustomerId(isExpanded ? null : customer.id)}
                      style={styles.customerHeader}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.topName}>{customer.name}</Text>
                        <Text style={styles.meta}>{customer.email}{customer.phone ? ` · ${customer.phone}` : ''}</Text>
                        <Text style={styles.meta}>
                          {customerOrders.length} order(s) · {money(customerOrderValue)} order value · {money(customerPaid)} marked paid
                        </Text>
                      </View>
                      <Text style={styles.featureArrow}>{isExpanded ? '−' : '+'}</Text>
                    </Pressable>
                    {isExpanded && (
                      customerOrders.length === 0
                        ? <Text style={styles.meta}>No orders for this customer.</Text>
                        : customerOrders.map(order => (
                          <View key={order.id} style={styles.customerOrder}>
                            <Text style={styles.topName}>
                              Order #{order.id} · {order.restaurant_name} · {money(Number(order.total) || 0)}
                            </Text>
                            <Text style={styles.meta}>
                              {order.created_at} · {order.status.replaceAll('_', ' ')} · {order.order_type}
                            </Text>
                            <Text style={styles.meta}>
                              Payment: {order.payment_method.replaceAll('_', ' ')} · {order.payment_status || 'unverified'}
                              {order.payment_updated_at ? ` · updated ${order.payment_updated_at}` : ''}
                            </Text>
                            {order.phone ? <Text style={styles.meta}>Payment/contact number: {order.phone}</Text> : null}
                            {order.address ? <Text style={styles.meta}>Delivery address: {order.address}</Text> : null}
                            <View style={styles.customerItems}>
                              {(order.items || []).map((item, index) => (
                                <Text key={`${order.id}-${item.id}-${index}`} style={styles.meta}>
                                  {item.name} × {item.quantity} · {money(Number(item.subtotal) || 0)}
                                </Text>
                              ))}
                            </View>
                            <View style={styles.paymentActions}>
                              {(['unpaid', 'paid', 'refunded'] as const).map(paymentStatus => (
                                <Pressable
                                  key={paymentStatus}
                                  accessibilityRole="button"
                                  onPress={() => void updateOrderPaymentStatus(order.id, paymentStatus)}
                                  style={[
                                    styles.userActionButton,
                                    order.payment_status === paymentStatus && styles.userActionButtonActive,
                                    paymentStatus === 'refunded' && order.payment_status === paymentStatus && styles.userActionButtonReject,
                                  ]}
                                >
                                  <Text style={styles.userActionText}>Mark {paymentStatus}</Text>
                                </Pressable>
                              ))}
                            </View>
                          </View>
                        ))
                    )}
                  </View>
                );
              })}
            <Text style={styles.sectionTitle}>Platform management</Text>
            {platformManagement.map(item => (
              <View key={item.title} style={styles.platformCard}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.topName}>{item.title}</Text>
                  <Text style={styles.meta}>{item.detail}</Text>
                </View>
                <View style={styles.platformValue}>
                  <Text style={styles.platformValueText}>{item.value}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {tab === 'rider' && (
        <View style={{ flex: 1 }}>
          <View style={styles.dashboardHeader}>
            <View><Text style={styles.brandEyebrow}>Delivery rider</Text><Text style={styles.brand}>Rider dashboard</Text></View>
            <Pressable onPress={() => setAccountOpen(true)}><Text style={styles.adminLink}>Account</Text></Pressable>
          </View>
          <ScrollView ref={riderDashboardScrollRef} contentContainerStyle={styles.dashboard}>
            {staffQueueError ? <Text style={styles.emptyText}>{staffQueueError}</Text> : null}
            <View style={styles.metrics}>
              <View style={styles.metric}><Text style={styles.metricLabel}>Today&apos;s deliveries</Text><Text style={styles.metricValue}>{orders.filter(order => order.payment_status === 'paid' && order.order_type === 'delivery').length}</Text></View>
              <View style={styles.metric}><Text style={styles.metricLabel}>Estimated earnings</Text><Text style={styles.metricValue}>{money(estimateRiderEarnings(orders))}</Text></View>
            </View>
            <Text
              style={styles.sectionTitle}
              onLayout={event => { riderLiveSectionOffset.current = event.nativeEvent.layout.y; }}
            >
              Live GPS navigation
            </Text>
            {activeRiderDelivery ? (
              <View style={styles.manageOrder}>
                <Text style={styles.manageName}>Active order #{activeRiderDelivery.id}</Text>
                <Text style={styles.meta}>
                  Customer: {activeRiderDelivery.customer_name || 'Customer'} · {activeRiderDelivery.address || 'No delivery address'}
                </Text>
                {riderPosition ? (
                  <Text style={styles.liveLocationText}>
                    Your live GPS: {riderPosition.latitude.toFixed(5)}, {riderPosition.longitude.toFixed(5)}
                  </Text>
                ) : (
                  <Text style={styles.meta}>{riderLocationError || 'Getting your GPS location…'}</Text>
                )}
                {activeRiderCustomerPosition ? (
                  <>
                    <Text style={styles.liveLocationText}>
                      Customer GPS: {activeRiderCustomerPosition.latitude.toFixed(5)}, {activeRiderCustomerPosition.longitude.toFixed(5)}
                    </Text>
                    <Text style={styles.meta}>
                      {riderToCustomerDistance === null
                        ? 'Waiting for your GPS location to calculate distance.'
                        : `Approx. ${riderToCustomerDistance.toFixed(1)} km direct distance to customer`}
                    </Text>
                    {activeRiderDelivery.customer_location_updated_at ? (
                      <Text style={styles.meta}>Customer location updated: {activeRiderDelivery.customer_location_updated_at}</Text>
                    ) : null}
                  </>
                ) : (
                  <Text style={styles.meta}>Customer has not shared GPS. Directions will use the delivery address.</Text>
                )}
                <Pressable onPress={() => void navigateToDelivery(activeRiderDelivery)} style={styles.riderActionButton}>
                  <Text style={styles.riderActionText}>Refresh directions to customer</Text>
                </Pressable>
              </View>
            ) : (
              <Text style={styles.emptyText}>Start a ready delivery to activate live GPS navigation.</Text>
            )}
            <Text style={styles.sectionTitle}>Rider tools</Text>
            {[
              [
                'Assignments',
                `${riderDeliveries.filter(order => order.status === 'ready').length} assignment(s) ready to accept`,
                () => riderDashboardScrollRef.current?.scrollTo({ y: riderOrdersSectionOffset.current, animated: true }),
              ],
              [
                'Navigation',
                'Accept a ready delivery and open directions',
                () => {
                  const active = riderDeliveries.find(order => order.status === 'out_for_delivery')
                    || riderDeliveries.find(order => order.status === 'ready');
                  if (active) void navigateToDelivery(active);
                  else Alert.alert('No ready assignments', 'A paid order must be marked ready by staff before you can accept it.');
                },
              ],
              [
                'Live tracking',
                'View live rider and customer locations',
                () => {
                  if (activeRiderDelivery) {
                    riderDashboardScrollRef.current?.scrollTo({ y: riderLiveSectionOffset.current, animated: true });
                    return;
                  }
                  const readyDelivery = riderDeliveries.find(order => order.status === 'ready');
                  if (readyDelivery) void navigateToDelivery(readyDelivery);
                  else Alert.alert('No active delivery', 'Accept a ready assignment to start live tracking.');
                },
              ],
              [
                'Restaurant & customer',
                'View assignment details or call the customer',
                () => {
                  const active = activeRiderDelivery || riderDeliveries.find(order => order.status === 'ready');
                  if (!active) {
                    Alert.alert('No active assignment', 'Accept a ready delivery to view restaurant and customer details.');
                    return;
                  }
                  Alert.alert(
                    `Order #${active.id}`,
                    `Restaurant: ${active.restaurant_name}\nCustomer: ${active.customer_name || 'Customer'}\nPhone: ${active.phone || 'Not provided'}\nAddress: ${active.address || 'Not provided'}`,
                    [
                      { text: 'Close', style: 'cancel' },
                      { text: 'Call customer', onPress: () => { void callRiderCustomer(active); } },
                    ],
                  );
                },
              ],
              [
                'Earnings',
                'View estimated commission on paid deliveries',
                () => {
                  const eligibleDeliveries = paidDeliveryOrders(orders);
                  Alert.alert(
                    'Rider earnings',
                    `${eligibleDeliveries.length} paid delivery(s)\nEstimated commission: ${money(estimateRiderEarnings(orders))}\nCommission is earned when delivery is completed.`,
                  );
                },
              ],
            ].map(([title, detail, action]) => (
              <Pressable key={String(title)} onPress={() => (action as () => void)()} style={styles.featureRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.topName}>{String(title)}</Text>
                  <Text style={styles.meta}>{String(detail)}</Text>
                </View>
                <Text style={styles.featureArrow}>›</Text>
              </Pressable>
            ))}
            <Text
              style={styles.sectionTitle}
              onLayout={event => { riderOrdersSectionOffset.current = event.nativeEvent.layout.y; }}
            >
              Customer delivery orders
            </Text>
            {riderQueueOrders.length === 0
              ? <Text style={styles.emptyText}>No customer delivery orders yet.</Text>
              : riderQueueOrders.map(order => (
                <View key={order.id} style={styles.manageOrder}>
                  <Text style={styles.manageName}>#{order.id} · {order.restaurant_name}</Text>
                  <Text style={styles.meta}>
                    {order.customer_name || 'Customer'} · {money(order.total)} · {order.payment_status || 'payment unverified'}
                  </Text>
                  <Text style={styles.meta}>Order status: {order.status.replaceAll('_', ' ')}</Text>
                  <Text style={styles.meta}>Address: {order.address || 'Not provided'}</Text>
                  {order.phone ? <Text style={styles.meta}>Phone: {order.phone}</Text> : null}
                  <View style={styles.customerItems}>
                    {(order.items || []).map((item, index) => (
                      <Text key={`${order.id}-${item.id}-${index}`} style={styles.meta}>
                        {item.name} × {item.quantity}
                      </Text>
                    ))}
                  </View>
                  {order.customer_latitude !== null && order.customer_longitude !== null &&
                   order.customer_latitude !== undefined && order.customer_longitude !== undefined ? (
                    <>
                      <Text style={styles.liveLocationText}>
                        Live customer location: {Number(order.customer_latitude).toFixed(5)}, {Number(order.customer_longitude).toFixed(5)}
                      </Text>
                      {order.customer_location_updated_at ? (
                        <Text style={styles.meta}>Updated: {order.customer_location_updated_at}</Text>
                      ) : null}
                    </>
                  ) : (
                    <Text style={styles.meta}>GPS not shared; navigation will use the delivery address.</Text>
                  )}
                  <View style={styles.riderActionRow}>
                    <Pressable onPress={() => void navigateToDelivery(order)} style={styles.riderActionButton}>
                      <Text style={styles.riderActionText}>
                        {order.payment_status === 'paid' && ['ready', 'out_for_delivery'].includes(order.status)
                          ? order.status === 'ready' ? 'Accept & navigate' : 'Navigate to customer'
                          : 'Preview customer location'}
                      </Text>
                    </Pressable>
                    {order.status === 'out_for_delivery' && (
                      <Pressable onPress={() => void updateOrderStatus(order.id, 'delivered')} style={styles.riderActionButton}>
                        <Text style={styles.riderActionText}>Mark delivered</Text>
                      </Pressable>
                    )}
                  </View>
                  {order.payment_status !== 'paid' ? (
                    <Text style={styles.meta}>Payment is not verified in the app. An admin must confirm it before packing and dispatch.</Text>
                  ) : !['ready', 'out_for_delivery'].includes(order.status) ? (
                    <Text style={styles.meta}>Waiting for staff to pack the order and mark it ready for pickup.</Text>
                  ) : null}
                </View>
              ))}
          </ScrollView>
        </View>
      )}

      {(tab === 'discover' || tab === 'favorites' || tab === 'orders') && bottomTabs}

      <Modal visible={accountOpen} transparent animationType="slide" onRequestClose={() => setAccountOpen(false)}>
        <View style={styles.sheetOverlay}>
          <View style={styles.accountSheet}>
            <View style={styles.sheetHandle} />
            {account ? (
              profileEditing ? (
                <>
                  <Text style={styles.screenTitle}>Edit profile</Text>
                  <TextInput
                    value={profileName}
                    onChangeText={setProfileName}
                    placeholder="Full name"
                    autoCapitalize="words"
                    style={styles.input}
                  />
                  <TextInput
                    value={profileEmail}
                    onChangeText={setProfileEmail}
                    placeholder="Email address"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    style={styles.input}
                  />
                  <TextInput
                    value={profilePhone}
                    onChangeText={setProfilePhone}
                    placeholder="Phone number (optional)"
                    keyboardType="phone-pad"
                    style={styles.input}
                  />
                  <Pressable
                    disabled={savingProfile}
                    onPress={() => void saveProfile()}
                    style={[styles.placeOrder, savingProfile && styles.disabledButton]}
                  >
                    <Text style={styles.placeOrderText}>{savingProfile ? 'Saving…' : 'Save changes'}</Text>
                  </Pressable>
                  <Pressable disabled={savingProfile} style={styles.closeSheet} onPress={() => setProfileEditing(false)}>
                    <Text style={styles.closeSheetText}>Cancel</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={styles.screenTitle}>{account.name}</Text>
                  <Text style={styles.meta}>{account.email}</Text>
                  <View style={styles.accountRoleBadge}><Text style={styles.accountRoleText}>{account.staff_role || account.role}</Text></View>
                  <Text style={styles.meta}>Status: {account.status}</Text>
                  <Pressable style={styles.placeOrder} onPress={editProfile}>
                    <Text style={styles.placeOrderText}>Edit profile</Text>
                  </Pressable>
                  {account.role === 'customer' && (
                    <>
                      <Text style={styles.sectionTitle}>Customer services</Text>
                      {[
                        ['Favorites & reorder', `${favorites.length} saved restaurants and one-tap past orders`],
                        ['Loyalty points', 'Earn points and unlock restaurant rewards'],
                        ['Saved addresses', 'Manage delivery addresses and scheduled orders'],
                        ['Payments', 'MTN MoMo, Airtel Money, card or cash'],
                        ['Order tracking', 'Live status, map tracking and delivery chat'],
                        ['Reviews', 'Rate dishes and restaurants after delivery'],
                        ['Group orders', 'Invite friends and split the bill'],
                      ].map(([title, detail]) => (
                        <Pressable key={title} onPress={() => Alert.alert(title, detail)} style={styles.featureRow}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.topName}>{title}</Text>
                            <Text style={styles.meta}>{detail}</Text>
                          </View>
                          <Text style={styles.featureArrow}>›</Text>
                        </Pressable>
                      ))}
                    </>
                  )}
                  <Pressable style={styles.placeOrder} onPress={() => {
                    const signedOutEmail = account.email.trim().toLowerCase();
                    setAuthEmail(signedOutEmail);
                    void storage.setItem('cuisines-saved-credentials', JSON.stringify({ email: signedOutEmail }))
                      .catch(() => Alert.alert('Email not saved', 'Enter your email manually the next time you sign in.'));
                    setProfileEditing(false);
                    setAccount(null);
                    setAccountOpen(false);
                  }}>
                    <Text style={styles.placeOrderText}>Sign out</Text>
                  </Pressable>
                </>
              )
            ) : (
              <>
                <Text style={styles.screenTitle}>{authMode === 'login' ? 'Sign in' : 'Create account'}</Text>
                <View style={styles.segment}>
                  {(['login', 'register'] as const).map(mode => (
                    <Pressable key={mode} onPress={() => setAuthMode(mode)} style={[styles.segmentButton, authMode === mode && styles.segmentActive]}>
                      <Text style={[styles.segmentText, authMode === mode && styles.segmentTextActive]}>{mode}</Text>
                    </Pressable>
                  ))}
                </View>
                {authMode === 'register' && <TextInput value={authName} onChangeText={setAuthName} placeholder="Full name" style={styles.input} />}
                <TextInput value={authEmail} onChangeText={setAuthEmail} placeholder="Email address" autoCapitalize="none" keyboardType="email-address" style={styles.input} />
                <View style={styles.passwordRow}>
                  <TextInput
                    value={authPassword}
                    onChangeText={setAuthPassword}
                    placeholder="Password (8+ characters)"
                    secureTextEntry={!showPassword}
                    style={styles.passwordInput}
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    onPress={() => setShowPassword(current => !current)}
                    style={styles.passwordToggle}
                  >
                    <Text style={styles.passwordToggleText}>{showPassword ? 'Hide' : 'Show'}</Text>
                  </Pressable>
                </View>
                {authMode === 'register' && (
                  <>
                    <Text style={styles.sectionTitle}>Account role</Text>
                    <View style={styles.roleRow}>
                      {(['customer', 'owner', 'rider'] as const).map(role => (
                        <Pressable key={role} onPress={() => setAuthRole(role)} style={[styles.roleChip, authRole === role && styles.roleChipActive]}>
                          <Text style={[styles.roleChipText, authRole === role && styles.roleChipTextActive]}>{role}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </>
                )}
                <Pressable style={styles.placeOrder} onPress={submitAuth}><Text style={styles.placeOrderText}>{authMode === 'login' ? 'Sign in' : 'Create account'}</Text></Pressable>
                {renderForgotPasswordLink()}
              </>
            )}
            <Pressable style={styles.closeSheet} onPress={() => setAccountOpen(false)}><Text style={styles.closeSheetText}>Close</Text></Pressable>
          </View>
        </View>
      </Modal>

      <Modal visible={selected !== null} animationType="slide" onRequestClose={() => setSelected(null)}>
        {selected && (
          <SafeAreaView style={styles.modalPage}>
            <View style={styles.modalHeader}>
              <Pressable onPress={() => setSelected(null)}><Text style={styles.backButton}>‹</Text></Pressable>
              <Text style={styles.modalTitle}>{selected.name}</Text>
              <Pressable onPress={() => toggleFavorite(selected.id)}><Text style={{ fontSize: 24, color: favorites.includes(selected.id) ? '#f06a44' : '#333' }}>{favorites.includes(selected.id) ? '♥' : '♡'}</Text></Pressable>
            </View>
            <Image source={{ uri: safeImageUri(selected.image) }} style={styles.detailImage} />
            <Text style={styles.detailName}>{selected.name}</Text>
            <Text style={styles.detailMeta}>{selected.cuisine} · ★ {selected.rating} · {selected.delivery_time}</Text>
            <FlatList
              data={items}
              keyExtractor={i => String(i.id)}
              contentContainerStyle={styles.menuList}
              renderItem={({ item }) => (
                <View style={styles.menuItem}>
                  <Image source={{ uri: safeImageUri(item.image) }} style={styles.menuImage} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.menuName}>{item.name}</Text>
                    <Text style={styles.menuDescription}>{item.description}</Text>
                    {item.dietary ? <Text style={styles.dietary}>{item.dietary}</Text> : null}
                    <Text style={styles.menuPrice}>{item.price_label || money(item.price)}</Text>
                  </View>
                  <Pressable disabled={!!item.sold_out} onPress={() => addToCart(item)} style={[styles.addButton, !!item.sold_out && styles.disabledButton]}>
                    <Text style={styles.addButtonText}>{item.sold_out ? 'Sold out' : '+'}</Text>
                  </Pressable>
                </View>
              )}
            />
            {cartCount > 0 && <Pressable style={styles.cartBar} onPress={() => setCartOpen(true)}><Text style={styles.cartBarText}>View cart ({cartCount})</Text><Text style={styles.cartBarPrice}>{money(cartTotal)}</Text></Pressable>}
          </SafeAreaView>
        )}
      </Modal>

      <Modal visible={cartOpen} transparent animationType="slide" onRequestClose={() => setCartOpen(false)}>
        <View style={styles.sheetOverlay}>
          <View style={styles.cartSheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.screenTitle}>Your order</Text>
            <ScrollView>
              {cart.map(c => (
                <View key={c.item.id} style={styles.cartRow}>
                  <View style={{ flex: 1 }}><Text style={styles.cartName}>{c.item.name}</Text><Text style={styles.meta}>{money(c.item.price)}</Text></View>
                  <View style={styles.quantity}>
                    <Pressable onPress={() => changeQuantity(c.item.id, -1)}><Text style={styles.quantityText}>−</Text></Pressable>
                    <Text style={styles.quantityCount}>{c.quantity}</Text>
                    <Pressable onPress={() => changeQuantity(c.item.id, 1)}><Text style={styles.quantityText}>＋</Text></Pressable>
                  </View>
                </View>
              ))}
              <Text style={styles.sectionTitle}>Order type</Text>
              <View style={styles.segment}>
                {['delivery','pickup','dine-in'].map(v => <Pressable key={v} onPress={() => setOrderType(v)} style={[styles.segmentButton, orderType === v && styles.segmentActive]}><Text style={[styles.segmentText, orderType === v && styles.segmentTextActive]}>{v}</Text></Pressable>)}
              </View>
              {orderType === 'delivery' && (
                <>
                  <TextInput value={address} onChangeText={(value) => { setAddress(value); setSavedAddress(value); }} placeholder="Delivery address" style={styles.input} />
                  <Pressable disabled={locationLoading} onPress={() => void shareCurrentLocation()} style={styles.locationButton}>
                    <Text style={styles.locationButtonText}>{locationLoading ? 'Getting your location…' : 'Use my live current location'}</Text>
                  </Pressable>
                  {customerLatitude !== null && customerLongitude !== null ? (
                    <Text style={styles.paymentNotice}>
                      GPS shared: {customerLatitude.toFixed(5)}, {customerLongitude.toFixed(5)}
                    </Text>
                  ) : null}
                  <View style={styles.segment}>
                    <Pressable onPress={() => setScheduledOrder(false)} style={[styles.segmentButton, !scheduledOrder && styles.segmentActive]}>
                      <Text style={[styles.segmentText, !scheduledOrder && styles.segmentTextActive]}>Order now</Text>
                    </Pressable>
                    <Pressable onPress={() => setScheduledOrder(true)} style={[styles.segmentButton, scheduledOrder && styles.segmentActive]}>
                      <Text style={[styles.segmentText, scheduledOrder && styles.segmentTextActive]}>Schedule</Text>
                    </Pressable>
                  </View>
                  {scheduledOrder && <TextInput value="" placeholder="Delivery date and time" style={styles.input} />}
                  <Text style={styles.meta}>Saved address: {savedAddress}</Text>
                </>
              )}
              <Text style={styles.sectionTitle}>Payment</Text>
              <View style={styles.paymentRow}>
                {['mobile_money','card','cash'].map(v => <Pressable key={v} onPress={() => setPayment(v)} style={[styles.payment, payment === v && styles.paymentActive]}><Text style={[styles.paymentText, payment === v && styles.paymentTextActive]}>{v === 'mobile_money' ? 'MoMo / Airtel' : v}</Text></Pressable>)}
              </View>
              {payment === 'mobile_money' ? (
                <>
                  <Text style={styles.meta}>Mobile money network</Text>
                  <View style={styles.paymentRow}>
                    {(['mtn', 'airtel'] as const).map(network => (
                      <Pressable key={network} onPress={() => setMobileMoneyNetwork(network)} style={[styles.payment, mobileMoneyNetwork === network && styles.paymentActive]}>
                        <Text style={[styles.paymentText, mobileMoneyNetwork === network && styles.paymentTextActive]}>{network.toUpperCase()}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <TextInput
                    value={mobileMoneyNumber}
                    onChangeText={setMobileMoneyNumber}
                    placeholder={`${mobileMoneyNetwork.toUpperCase()} number`}
                    keyboardType="phone-pad"
                    style={styles.input}
                  />
                  <Text style={styles.paymentNotice}>Your PIN is entered only in the secure network prompt.</Text>
                </>
              ) : (
                <TextInput value={phone} onChangeText={setPhone} placeholder="Phone number" keyboardType="phone-pad" style={styles.input} />
              )}
              <TextInput value={instructions} onChangeText={setInstructions} placeholder="Special instructions" multiline style={[styles.input, { height: 72 }]} />
            </ScrollView>
            <Pressable disabled={placingOrder} style={[styles.placeOrder, placingOrder && styles.disabledButton]} onPress={() => { void placeOrder(); }}>
              <Text style={styles.placeOrderText}>{placingOrder ? 'Placing order…' : `Place order · ${money(cartTotal + (orderType === 'delivery' ? deliveryFee : 0))}`}</Text>
            </Pressable>
            <Pressable style={styles.closeSheet} onPress={() => setCartOpen(false)}><Text style={styles.closeSheetText}>Continue shopping</Text></Pressable>
          </View>
        </View>
      </Modal>
      </>
      )}
    </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#faf8f5' },
  authLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  authPage: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 40 },
  authTitle: { fontSize: 30, fontWeight: '900', color: '#26231f', marginBottom: 18 },
  header: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brandEyebrow: { color: '#83786f', fontSize: 12, marginBottom: 2 },
  brand: { fontSize: 27, fontWeight: '900', color: '#20201f' },
  brandDot: { color: '#f06a44', fontSize: 10 },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#20201f', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  searchRow: { flexDirection: 'row', paddingHorizontal: 18, gap: 8 },
  search: { flex: 1, backgroundColor: '#fff', borderRadius: 14, paddingHorizontal: 14, height: 48, borderWidth: 1, borderColor: '#eee8e1' },
  searchButton: { height: 48, borderRadius: 14, backgroundColor: '#f06a44', paddingHorizontal: 14, justifyContent: 'center' },
  searchButtonText: { color: '#fff', fontWeight: '800' },
  chips: { paddingHorizontal: 18, paddingVertical: 12, gap: 8 },
  chip: { height: 36, borderRadius: 18, borderWidth: 1, borderColor: '#ddd5cc', paddingHorizontal: 16, justifyContent: 'center', backgroundColor: '#fff' },
  chipActive: { backgroundColor: '#20201f', borderColor: '#20201f' },
  chipText: { color: '#625950', fontWeight: '700' },
  chipTextActive: { color: '#fff' },
  filterChip: { height: 34, borderRadius: 17, borderWidth: 1, borderColor: '#ddd5cc', paddingHorizontal: 13, justifyContent: 'center', backgroundColor: '#fff' },
  list: { paddingHorizontal: 18, paddingBottom: 100, gap: 14 },
  restaurantCard: { backgroundColor: '#fff', borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: '#eee8e1' },
  restaurantImage: { width: '100%', height: 170 },
  favoriteButton: { position: 'absolute', right: 12, top: 12, width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(255,255,255,.94)', alignItems: 'center', justifyContent: 'center' },
  restaurantInfo: { padding: 14, flexDirection: 'row', alignItems: 'center' },
  restaurantName: { fontSize: 17, fontWeight: '800', color: '#26231f' },
  meta: { color: '#81776e', fontSize: 12, marginTop: 4 },
  deliveryTime: { color: '#4d7b55', backgroundColor: '#edf6ef', paddingHorizontal: 8, paddingVertical: 6, borderRadius: 8, fontWeight: '800', fontSize: 11 },
  centerText: { textAlign: 'center', marginTop: 50, color: '#81776e' },
  bottomBar: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 74, backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: '#eee8e1', flexDirection: 'row', alignItems: 'center' },
  tabButton: { flex: 1, alignItems: 'center' },
  tabIcon: { fontSize: 18, color: '#aaa197' },
  tabText: { fontSize: 11, marginTop: 3, color: '#aaa197', fontWeight: '700' },
  tabActive: { color: '#f06a44' },
  screenTitle: { fontSize: 24, fontWeight: '900', color: '#26231f', marginBottom: 14 },
  emptyText: { color: '#81776e', textAlign: 'center', marginTop: 40, lineHeight: 20 },
  orderCard: { backgroundColor: '#fff', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#eee8e1' },
  orderTop: { flexDirection: 'row', justifyContent: 'space-between' },
  status: { textTransform: 'capitalize', color: '#b35a3e', backgroundColor: '#fff0e9', paddingHorizontal: 9, paddingVertical: 6, borderRadius: 8, fontSize: 11, fontWeight: '800' },
  progressTrack: { height: 5, backgroundColor: '#eee8e1', borderRadius: 3, marginTop: 18, marginBottom: 16, flexDirection: 'row', justifyContent: 'space-between' },
  progressDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#ddd5cc', top: -4 },
  progressDotActive: { backgroundColor: '#f06a44' },
  orderTotal: { color: '#81776e' },
  dashboardHeader: { padding: 18, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#20201f' },
  adminLink: { color: '#fff', borderWidth: 1, borderColor: '#666', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, fontWeight: '800' },
  dashboard: { padding: 16, paddingBottom: 100, gap: 10 },
  metrics: { flexDirection: 'row', gap: 8 },
  metric: { flex: 1, minHeight: 92, backgroundColor: '#fff', borderRadius: 14, padding: 12, justifyContent: 'space-between', borderWidth: 1, borderColor: '#eee8e1' },
  metricLabel: { color: '#81776e', fontSize: 11 },
  metricValue: { color: '#26231f', fontSize: 16, fontWeight: '900' },
  sectionTitle: { fontSize: 17, fontWeight: '900', color: '#26231f', marginTop: 14, marginBottom: 6 },
  manageOrder: { backgroundColor: '#fff', borderRadius: 14, padding: 12, borderWidth: 1, borderColor: '#eee8e1', gap: 8 },
  manageName: { fontWeight: '800', color: '#26231f' },
  statusButton: { marginRight: 6, backgroundColor: '#f4eee8', borderRadius: 8, paddingHorizontal: 9, paddingVertical: 7 },
  statusButtonText: { fontSize: 10, fontWeight: '800', color: '#625950', textTransform: 'capitalize' },
  topRow: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#eee8e1', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reportRow: { backgroundColor: '#fff', borderRadius: 10, padding: 12, borderWidth: 1, borderColor: '#eee8e1', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  customerCard: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#eee8e1', gap: 10 },
  customerHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  customerOrder: { borderTopWidth: 1, borderTopColor: '#eee8e1', paddingTop: 10, gap: 4 },
  customerItems: { marginTop: 4, paddingLeft: 8 },
  paymentActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  topName: { fontWeight: '800', color: '#26231f' },
  userActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, marginLeft: 8 },
  userActionButton: { backgroundColor: '#f4eee8', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 7 },
  userActionButtonActive: { backgroundColor: '#dceede' },
  userActionButtonDisabled: { opacity: 0.55 },
  userActionButtonReject: { backgroundColor: '#f8dcd5' },
  userActionText: { fontSize: 10, fontWeight: '800', color: '#625950' },
  platformCard: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#eee8e1', flexDirection: 'row', alignItems: 'center', gap: 10 },
  platformValue: { minWidth: 58, minHeight: 58, borderRadius: 29, backgroundColor: '#fff0e9', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  platformValueText: { color: '#b35a3e', fontSize: 12, fontWeight: '900', textAlign: 'center' },
  riderActionRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  riderActionButton: { backgroundColor: '#20201f', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
  riderActionText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  locationButton: { height: 44, borderRadius: 10, borderWidth: 1, borderColor: '#f06a44', alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  locationButtonText: { color: '#b35a3e', fontWeight: '800', fontSize: 12 },
  liveLocationText: { color: '#4d7b55', fontSize: 12, fontWeight: '800', marginTop: 4 },
  featureRow: { backgroundColor: '#fff', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#eee8e1', flexDirection: 'row', alignItems: 'center' },
  featureArrow: { color: '#f06a44', fontSize: 24, marginLeft: 12 },
  role: { color: '#f06a44', fontWeight: '800', textTransform: 'uppercase', fontSize: 11 },
  modalPage: { flex: 1, backgroundColor: '#faf8f5' },
  modalHeader: { height: 52, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { fontSize: 34, lineHeight: 34, width: 40 },
  modalTitle: { fontWeight: '900', fontSize: 16 },
  detailImage: { width: '100%', height: 190 },
  detailName: { fontSize: 25, fontWeight: '900', paddingHorizontal: 18, marginTop: 14, color: '#26231f' },
  detailMeta: { color: '#81776e', paddingHorizontal: 18, marginTop: 4 },
  menuList: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 100, gap: 10 },
  menuItem: { backgroundColor: '#fff', borderRadius: 14, padding: 10, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#eee8e1' },
  menuImage: { width: 82, height: 82, borderRadius: 10 },
  menuName: { fontSize: 15, fontWeight: '800' },
  menuDescription: { fontSize: 11, color: '#81776e', marginTop: 3 },
  dietary: { color: '#4d7b55', fontSize: 10, marginTop: 4, fontWeight: '800' },
  menuPrice: { marginTop: 5, fontWeight: '900', color: '#26231f' },
  addButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#20201f', alignItems: 'center', justifyContent: 'center' },
  disabledButton: { backgroundColor: '#cfc8c1' },
  addButtonText: { color: '#fff', fontSize: 16, fontWeight: '900' },
  cartBar: { position: 'absolute', bottom: 14, left: 18, right: 18, height: 58, backgroundColor: '#f06a44', borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  cartBarText: { color: '#fff', fontWeight: '900' },
  cartBarPrice: { color: '#fff', fontWeight: '900' },
  sheetOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,.35)', justifyContent: 'flex-end' },
  cartSheet: { maxHeight: '88%', backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 18 },
  sheetHandle: { alignSelf: 'center', width: 44, height: 5, borderRadius: 3, backgroundColor: '#ddd5cc', marginBottom: 12 },
  accountSheet: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 8, paddingBottom: 18 },
  accountRoleBadge: { alignSelf: 'flex-start', marginVertical: 10, borderRadius: 10, backgroundColor: '#fff0e9', paddingHorizontal: 12, paddingVertical: 8 },
  accountRoleText: { color: '#b35a3e', fontWeight: '900', textTransform: 'capitalize' },
  roleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 },
  roleChip: { borderWidth: 1, borderColor: '#ddd5cc', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  roleChipActive: { backgroundColor: '#20201f', borderColor: '#20201f' },
  roleChipText: { color: '#81776e', fontSize: 11, fontWeight: '800', textTransform: 'capitalize' },
  roleChipTextActive: { color: '#fff' },
  cartRow: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#eee8e1', paddingVertical: 10 },
  cartName: { fontWeight: '800' },
  quantity: { width: 104, height: 38, borderRadius: 19, backgroundColor: '#f4eee8', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  quantityText: { fontSize: 18, fontWeight: '800' },
  quantityCount: { fontWeight: '900' },
  segment: { flexDirection: 'row', backgroundColor: '#f4eee8', borderRadius: 12, padding: 4, marginBottom: 8 },
  segmentButton: { flex: 1, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  segmentActive: { backgroundColor: '#20201f' },
  segmentText: { color: '#81776e', fontWeight: '800', fontSize: 12, textTransform: 'capitalize' },
  segmentTextActive: { color: '#fff' },
  input: { height: 48, borderWidth: 1, borderColor: '#ddd5cc', borderRadius: 12, marginTop: 8, paddingHorizontal: 12, backgroundColor: '#fff' },
  passwordRow: { height: 48, borderWidth: 1, borderColor: '#ddd5cc', borderRadius: 12, marginTop: 8, backgroundColor: '#fff', flexDirection: 'row', alignItems: 'center' },
  passwordInput: { flex: 1, height: '100%', paddingHorizontal: 12 },
  passwordToggle: { height: '100%', paddingHorizontal: 14, justifyContent: 'center' },
  passwordToggleText: { color: '#f06a44', fontWeight: '800' },
  paymentRow: { flexDirection: 'row', gap: 8 },
  payment: { flex: 1, height: 42, borderRadius: 10, borderWidth: 1, borderColor: '#ddd5cc', alignItems: 'center', justifyContent: 'center' },
  paymentActive: { backgroundColor: '#fff0e9', borderColor: '#f06a44' },
  paymentText: { fontSize: 11, fontWeight: '800', color: '#81776e', textTransform: 'capitalize' },
  paymentTextActive: { color: '#b35a3e' },
  paymentNotice: { fontSize: 11, color: '#81776e', marginTop: 2 },
  placeOrder: { height: 54, borderRadius: 14, backgroundColor: '#f06a44', alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  placeOrderText: { color: '#fff', fontWeight: '900', fontSize: 16 },
  closeSheet: { height: 36, alignItems: 'center', justifyContent: 'center' },
  closeSheetText: { color: '#81776e', fontWeight: '700' },
});
