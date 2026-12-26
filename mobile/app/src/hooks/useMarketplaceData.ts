import { AppState } from "react-native";
import { useCallback, useEffect, useRef, useState } from "react";

import { apiConfig } from "../config/api";
import { api, GigListQuery } from "../services/api";
import {
  BookingItem,
  ConversationItem,
  EventType,
  GigListItem,
  MeResponse,
  NotificationItem,
  TalentCategory,
  TalentMediaItem,
  TalentProfileMe,
  TalentListItem,
} from "../services/api/types";
import { ChatSocketPayload, NotificationSocketPayload, toMessageItem } from "../services/realtime/types";

type MarketplaceDataState = {
  me: MeResponse | null;
  talents: TalentListItem[];
  gigs: GigListItem[];
  myGigs: GigListItem[];
  gigsCount: number;
  allGigsCount: number;
  myGigsCount: number;
  bookings: BookingItem[];
  conversations: ConversationItem[];
  notifications: NotificationItem[];
  unreadCount: number;
  categories: TalentCategory[];
  eventTypes: EventType[];
  talentProfile: TalentProfileMe | null;
  talentMedia: TalentMediaItem[];
  gigsNextPage: number | null;
  myGigsNextPage: number | null;
};

const initialState: MarketplaceDataState = {
  me: null,
  talents: [],
  gigs: [],
  myGigs: [],
  gigsCount: 0,
  allGigsCount: 0,
  myGigsCount: 0,
  bookings: [],
  conversations: [],
  notifications: [],
  unreadCount: 0,
  categories: [],
  eventTypes: [],
  talentProfile: null,
  talentMedia: [],
  gigsNextPage: 1,
  myGigsNextPage: null,
};

export function useMarketplaceData(token: string) {
  const [data, setData] = useState<MarketplaceDataState>(initialState);
  const [loading, setLoading] = useState(true);
  const [loadingMoreGigs, setLoadingMoreGigs] = useState(false);
  const [loadingMoreMyGigs, setLoadingMoreMyGigs] = useState(false);
  const [gigSearchLoading, setGigSearchLoading] = useState(false);
  const [gigSearchError, setGigSearchError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notificationSocketConnected, setNotificationSocketConnected] = useState(false);
  const loadingMoreGigsRef = useRef(false);
  const loadingMoreMyGigsRef = useRef(false);
  const gigQueryRef = useRef<GigListQuery>({});
  const gigSearchRequestRef = useRef(0);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    setGigSearchError(null);
    gigQueryRef.current = {};
    try {
      const me = await api.me(token);
      const [talentsResult, gigsResult, bookingsResult, conversationsResult, notificationsResult, unreadResult, categoriesResult, eventTypesResult, myGigsResult] =
        await Promise.allSettled([
          api.talents(),
          api.gigsPage(token, 1),
          api.bookings(token),
          api.conversations(token),
          api.notifications(token),
          api.unreadNotificationCount(token),
          api.talentCategories(),
          api.eventTypes(),
          me.capabilities?.includes("organizer") ? api.myGigsPage(token, 1) : Promise.reject(new Error("Organizer workspace unavailable")),
        ]);

      const [talentProfileResult, talentMediaResult] =
        me.capabilities?.includes("talent")
          ? await Promise.allSettled([api.talentMe(token), api.talentMedia(token)])
          : [null, null];

      setData((current) => ({
        me,
        talents: talentsResult?.status === "fulfilled" ? talentsResult.value : current.talents,
        gigs: gigsResult?.status === "fulfilled" ? gigsResult.value.results : current.gigs,
        myGigs: myGigsResult?.status === "fulfilled" ? myGigsResult.value.results : current.myGigs,
        gigsCount: gigsResult?.status === "fulfilled" ? gigsResult.value.count : current.gigsCount,
        allGigsCount: gigsResult?.status === "fulfilled" ? gigsResult.value.count : current.allGigsCount,
        myGigsCount: myGigsResult?.status === "fulfilled" ? myGigsResult.value.count : current.myGigsCount,
        gigsNextPage:
          gigsResult?.status === "fulfilled" && gigsResult.value.next
            ? 2
            : null,
        myGigsNextPage:
          myGigsResult?.status === "fulfilled" && myGigsResult.value.next
            ? 2
            : null,
        bookings: bookingsResult?.status === "fulfilled" ? bookingsResult.value : current.bookings,
        conversations: conversationsResult?.status === "fulfilled" ? conversationsResult.value : current.conversations,
        notifications: notificationsResult?.status === "fulfilled" ? notificationsResult.value : current.notifications,
        unreadCount: unreadResult?.status === "fulfilled" ? unreadResult.value.unread_count : current.unreadCount,
        categories: categoriesResult?.status === "fulfilled" ? categoriesResult.value : current.categories,
        eventTypes: eventTypesResult?.status === "fulfilled" ? eventTypesResult.value : current.eventTypes,
        talentProfile:
          talentProfileResult && talentProfileResult.status === "fulfilled"
            ? talentProfileResult.value
            : me.capabilities?.includes("talent")
              ? current.talentProfile
              : null,
        talentMedia:
          talentMediaResult && talentMediaResult.status === "fulfilled"
            ? talentMediaResult.value
            : me.capabilities?.includes("talent")
              ? current.talentMedia
              : [],
      }));

      const criticalFailure =
        gigsResult.status === "rejected"
          ? gigsResult.reason
          : bookingsResult.status === "rejected"
            ? bookingsResult.reason
            : null;

      setError(criticalFailure instanceof Error ? criticalFailure.message : null);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Unable to load marketplace data.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  const refreshBookings = useCallback(async () => {
    try {
      const bookings = await api.bookings(token);
      setData((current) => ({ ...current, bookings }));
    } catch {
      // Keep the current booking list if a background reconciliation request fails.
    }
  }, [token]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let socket: WebSocket | null = null;
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;
    let reconnectAttempts = 0;
    let isMounted = true;

    const syncBooking = async (bookingId: string) => {
      try {
        const booking = await api.bookingDetail(token, bookingId);
        if (!isMounted) return;
        setData((current) => {
          const exists = current.bookings.some((item) => item.id === booking.id);
          return {
            ...current,
            bookings: exists
              ? current.bookings.map((item) => (item.id === booking.id ? booking : item))
              : [booking, ...current.bookings],
          };
        });
      } catch {
        // A later foreground reconciliation can recover a temporarily unavailable detail request.
      }
    };

    const connect = () => {
      socket = new WebSocket(`${apiConfig.wsBaseUrl}/ws/notifications/?token=${token}`);

      socket.onopen = () => {
        reconnectAttempts = 0;
        if (isMounted) setNotificationSocketConnected(true);
      };

      socket.onmessage = (messageEvent) => {
        const payload = JSON.parse(messageEvent.data) as NotificationSocketPayload;
        if (payload.event === "booking.updated" && payload.booking_id) {
          void syncBooking(payload.booking_id);
        }
        if (payload.event === "notification.created" && payload.notification) {
          setData((current) => ({
            ...current,
            notifications: [payload.notification as NotificationItem, ...current.notifications].slice(0, 30),
            unreadCount: typeof payload.unread_count === "number" ? payload.unread_count : current.unreadCount + 1,
          }));
          const bookingId = payload.notification.payload_json?.booking_id;
          if (typeof bookingId === "string") {
            void syncBooking(bookingId);
          }
        }
      };

      socket.onclose = () => {
        if (!isMounted) return;
        setNotificationSocketConnected(false);
        const delay = Math.min(1000 * 2 ** reconnectAttempts, 8000);
        reconnectAttempts += 1;
        reconnectTimeout = setTimeout(connect, delay);
      };

      socket.onerror = () => {
        if (isMounted) setNotificationSocketConnected(false);
      };
    };

    connect();

    return () => {
      isMounted = false;
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
      }
      socket?.close();
      setNotificationSocketConnected(false);
    };
  }, [token]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") void refreshBookings();
    });
    return () => subscription.remove();
  }, [refreshBookings]);

  const applyChatEvent = useCallback((event: ChatSocketPayload) => {
    if (event.event === "message.created") {
      setData((current) => ({
        ...current,
        conversations: current.conversations.map((conversation) =>
          conversation.id === event.message.conversation_id
            ? {
                ...conversation,
                last_message_at: event.message.created_at,
                last_message: toMessageItem(event.message),
              }
            : conversation,
        ),
      }));
      return;
    }

    if (event.event === "message.read") {
      setData((current) => ({
        ...current,
        conversations: current.conversations.map((conversation) =>
          conversation.id === event.conversation_id && conversation.last_message
            ? {
                ...conversation,
                last_message: {
                  ...conversation.last_message,
                  read_at: event.read_at,
                },
              }
            : conversation,
        ),
      }));
    }
  }, []);

  const markNotificationReadLocal = useCallback((notificationId: string) => {
    setData((current) => {
      const notifications = current.notifications.map((notification) =>
        notification.id === notificationId && !notification.read_at
          ? {
              ...notification,
              read_at: new Date().toISOString(),
            }
          : notification,
      );

      return {
        ...current,
        notifications,
        unreadCount: notifications.filter((notification) => !notification.read_at).length,
      };
    });
  }, []);

  const searchGigs = useCallback(async (query: GigListQuery) => {
    const requestId = gigSearchRequestRef.current + 1;
    gigSearchRequestRef.current = requestId;
    gigQueryRef.current = query;
    setGigSearchLoading(true);
    setGigSearchError(null);
    try {
      const response = await api.gigsPage(token, 1, query);
      if (requestId !== gigSearchRequestRef.current) return;
      setData((current) => ({
        ...current,
        gigs: response.results,
        gigsCount: response.count,
        gigsNextPage: response.next ? 2 : null,
      }));
    } catch (caught) {
      if (requestId === gigSearchRequestRef.current) {
        setGigSearchError(caught instanceof Error ? caught.message : "Unable to search opportunities.");
      }
    } finally {
      if (requestId === gigSearchRequestRef.current) setGigSearchLoading(false);
    }
  }, [token]);

  const loadMoreGigs = useCallback(async () => {
    if (!data.gigsNextPage || loadingMoreGigsRef.current) return;
    loadingMoreGigsRef.current = true;
    setLoadingMoreGigs(true);
    try {
      const response = await api.gigsPage(token, data.gigsNextPage, gigQueryRef.current);
      setData((current) => ({
        ...current,
        gigs: [...current.gigs, ...response.results.filter((item) => !current.gigs.some((existing) => existing.id === item.id))],
        gigsNextPage: response.next ? (current.gigsNextPage ?? 1) + 1 : null,
      }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load more gigs.");
    } finally {
      loadingMoreGigsRef.current = false;
      setLoadingMoreGigs(false);
    }
  }, [data.gigsNextPage, token]);

  const loadMoreMyGigs = useCallback(async () => {
    if (!data.myGigsNextPage || loadingMoreMyGigsRef.current) return;
    loadingMoreMyGigsRef.current = true;
    setLoadingMoreMyGigs(true);
    try {
      const response = await api.myGigsPage(token, data.myGigsNextPage);
      setData((current) => ({
        ...current,
        myGigs: [...current.myGigs, ...response.results.filter((item) => !current.myGigs.some((existing) => existing.id === item.id))],
        myGigsNextPage: response.next ? (current.myGigsNextPage ?? 1) + 1 : null,
      }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Unable to load more gigs.");
    } finally {
      loadingMoreMyGigsRef.current = false;
      setLoadingMoreMyGigs(false);
    }
  }, [data.myGigsNextPage, token]);

  return {
    ...data,
    loading,
    loadingMoreGigs,
    loadingMoreMyGigs,
    gigSearchLoading,
    gigSearchError,
    error,
    refresh,
    refreshBookings,
    applyChatEvent,
    markNotificationReadLocal,
    searchGigs,
    loadMoreGigs,
    loadMoreMyGigs,
    notificationSocketConnected,
  };
}
