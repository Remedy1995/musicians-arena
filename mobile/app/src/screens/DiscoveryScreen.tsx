import { LinearGradient } from "expo-linear-gradient";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { ActivityIndicator, Image, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { UserRole } from "../AppShell";
import { useMarketplaceData } from "../hooks/useMarketplaceData";
import { GigListItem, NotificationItem, TalentDetailItem, TalentListItem, TalentMediaItem, UserSummary } from "../services/api/types";
import { api } from "../services/api";
import { ApiError } from "../services/api/client";
import { GigCard } from "../components/GigCard";
import { FilterDropdown } from "../components/FilterDropdown";
import { PrimaryButton } from "../components/PrimaryButton";
import { Screen } from "../components/Screen";
import { SectionHeader } from "../components/SectionHeader";
import { SecondaryButton } from "../components/SecondaryButton";
import { TalentCard } from "../components/TalentCard";
import { ProfileAvatar } from "../components/ProfileAvatar";
import { TextField } from "../components/TextField";
import { TopBar } from "../components/TopBar";
import { theme } from "../theme/theme";

type DiscoveryScreenProps = {
  role: UserRole;
  currentUser: UserSummary;
  token: string;
  onNavigateTab: (tab: "discover" | "gigs" | "messages" | "bookings" | "profile") => void;
  onWorkspacePress?: () => void;
  onOpenGig?: (gigId: string) => void;
  onOpenBooking?: (bookingId: string) => void;
  onOpenConversation?: (conversationId: string) => void;
  onStackedDetailChange?: (open: boolean) => void;
  marketplace: ReturnType<typeof useMarketplaceData>;
};

export function DiscoveryScreen({ role, currentUser, token, onNavigateTab, onWorkspacePress, onOpenGig, onOpenBooking, onOpenConversation, onStackedDetailChange, marketplace }: DiscoveryScreenProps) {
  const [inboxOpen, setInboxOpen] = useState(false);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeCategoryId, setActiveCategoryId] = useState("");
  const [activeGigFilterKey, setActiveGigFilterKey] = useState("");
  const [talentResults, setTalentResults] = useState<TalentListItem[]>([]);
  const [talentSearchLoading, setTalentSearchLoading] = useState(false);
  const [talentSearchError, setTalentSearchError] = useState<string | null>(null);
  const [selectedTalent, setSelectedTalent] = useState<TalentDetailItem | null>(null);
  const [selectedTalentSummary, setSelectedTalentSummary] = useState<TalentListItem | null>(null);
  const [talentDetailLoading, setTalentDetailLoading] = useState(false);
  const [talentDetailError, setTalentDetailError] = useState<string | null>(null);
  const talentSearchRequest = useRef(0);
  const gigQueryWasActive = useRef(false);

  async function openTalentDetail(talent: TalentListItem) {
    setSelectedTalentSummary(talent);
    setTalentDetailLoading(true);
    setTalentDetailError(null);
    try {
      setSelectedTalent(await api.talentDetail(talent.id, token));
    } catch (caught) {
      setTalentDetailError(caught instanceof ApiError ? caught.message : "Unable to load this talent profile.");
    } finally {
      setTalentDetailLoading(false);
    }
  }

  async function handleNotificationPress(notification: NotificationItem) {
    setNotificationError(null);
    try {
      if (!notification.read_at) {
        await api.markNotificationRead(token, notification.id);
        marketplace.markNotificationReadLocal(notification.id);
      }
    } catch (caught) {
      setNotificationError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to mark notification as read.");
    }
    const payload = notification.payload_json;
    const gigId = typeof payload.gig_id === "string" ? payload.gig_id : null;
    const bookingId = typeof payload.booking_id === "string" ? payload.booking_id : null;
    const conversationId = typeof payload.conversation_id === "string" ? payload.conversation_id : null;
    setInboxOpen(false);
    if (bookingId) onOpenBooking?.(bookingId);
    else if (conversationId) onOpenConversation?.(conversationId);
    else if (gigId) onOpenGig?.(gigId);
  }

  useEffect(() => {
    if (role !== "client") return;

    let cancelled = false;
    const requestId = talentSearchRequest.current + 1;
    talentSearchRequest.current = requestId;
    const timeout = setTimeout(() => {
      setTalentSearchLoading(true);
      setTalentSearchError(null);
      void api
        .talents(search, activeCategoryId)
        .then((results) => {
          if (!cancelled && requestId === talentSearchRequest.current) setTalentResults(results);
        })
        .catch((caught) => {
          if (!cancelled && requestId === talentSearchRequest.current) {
            setTalentSearchError(caught instanceof ApiError ? caught.message : "Unable to search talents right now.");
          }
        })
        .finally(() => {
          if (!cancelled && requestId === talentSearchRequest.current) setTalentSearchLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [activeCategoryId, role, search]);

  useEffect(() => {
    if (role !== "talent") return;

    const hasQuery = Boolean(search.trim() || activeGigFilterKey);
    if (!hasQuery) {
      if (gigQueryWasActive.current) {
        gigQueryWasActive.current = false;
        void marketplace.searchGigs({});
      }
      return;
    }

    gigQueryWasActive.current = true;
    const timeout = setTimeout(() => {
      const query = search.trim();
      if (activeGigFilterKey.startsWith("event:")) {
        void marketplace.searchGigs({ search: query, eventType: activeGigFilterKey.slice("event:".length) });
      } else if (activeGigFilterKey.startsWith("category:")) {
        void marketplace.searchGigs({ search: query, requiredCategory: activeGigFilterKey.slice("category:".length) });
      } else {
        void marketplace.searchGigs({ search: query });
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [activeGigFilterKey, marketplace.searchGigs, role, search]);

  useEffect(() => {
    onStackedDetailChange?.(inboxOpen || Boolean(selectedTalent || talentDetailLoading || talentDetailError));
    return () => onStackedDetailChange?.(false);
  }, [inboxOpen, onStackedDetailChange, selectedTalent, talentDetailError, talentDetailLoading]);

  const filteredTalents = role === "client" ? talentResults : marketplace.talents;
  // A talent can browse and interact with peers, but should never see their own
  // profile presented as a recommendation or benchmark.
  const visibleTalents = filteredTalents.filter((talent) => role !== "talent" || talent.user_id !== currentUser.id);
  const hasTalentQuery = role === "client" && Boolean(search.trim() || activeCategoryId);
  const hasGigQuery = role === "talent" && Boolean(search.trim() || activeGigFilterKey);
  const talents = hasTalentQuery ? visibleTalents : visibleTalents.slice(0, 5);
  const skillFilterOptions = [
    { key: "", label: "All skills" },
    ...marketplace.categories.map((category) => ({ key: category.id, label: category.name })),
  ];
  const gigFilterOptions = [
    { key: "", label: "All opportunities" },
    ...marketplace.categories.map((category) => ({ key: `category:${category.id}`, label: category.name })),
    ...marketplace.eventTypes.map((eventType) => ({ key: `event:${eventType.id}`, label: eventType.name })),
  ];
  const gigs = hasGigQuery ? marketplace.gigs : marketplace.gigs.slice(0, 3);
  const hasOpenGigs = marketplace.allGigsCount > 0;
  const roleSummary =
    role === "client"
      ? {
          heroColors: [theme.semanticColors.warningSoft, theme.semanticColors.surface] as const,
          eyebrow: "Organizer workspace",
          heroTitle: "Find the right talent for your event.",
          heroBody: "Post an opportunity, review talent, and move the right fit into a booking.",
          searchTitle: "Find talent for your event",
          searchPlaceholder: "Search keyboardists, worship leaders, MCs, brass sections...",
          featuredTitle: "Recommended talents",
          gigsTitle: "",
          heroStats: [
            { value: `${marketplace.myGigsCount}`, label: "your gigs" },
            { value: `${marketplace.bookings.length}`, label: "active hires" },
          ],
          heroCta: "Manage opportunity gigs",
        }
      : {
          heroColors: [theme.semanticColors.infoSoft, theme.semanticColors.surface] as const,
          eyebrow: "Talent workspace",
          heroTitle: "Find your next live opportunity.",
          heroBody: "Browse matching gigs, show your work, and respond when the fit feels right.",
          searchTitle: "Find your next opportunity",
          searchPlaceholder: "Search gigs, cities, worship events, and live opportunities...",
          featuredTitle: "Discover other talents",
          gigsTitle: "Open gigs near you",
          heroStats: [
            { value: `${marketplace.gigsCount}`, label: "matching gigs" },
            { value: `${marketplace.bookings.length}`, label: "active bookings" },
          ],
          heroCta: "Manage portfolio",
        };

  const searchPanel = (
    <View style={styles.searchCard}>
      <Text style={styles.searchTitle}>{roleSummary.searchTitle}</Text>
      <TextInput
        placeholder={roleSummary.searchPlaceholder}
        placeholderTextColor={theme.semanticColors.textMuted}
        style={styles.searchInput}
        value={search}
        onChangeText={setSearch}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
      />
      {role === "talent" ? (
        <FilterDropdown
          options={gigFilterOptions}
          visibleOptions={gigFilterOptions.slice(1, 3)}
          selectedKey={activeGigFilterKey}
          onChange={setActiveGigFilterKey}
          headerLabel="Filter opportunities"
          menuTitle="All opportunities"
          countLabel={`${marketplace.gigsCount} shown`}
        />
      ) : null}
      {role === "client" && talentSearchLoading ? <Text style={styles.searchStatus}>Searching the talent directory...</Text> : null}
      {role === "client" && talentSearchError ? <Text style={styles.errorText}>{talentSearchError}</Text> : null}
      {role === "talent" && marketplace.gigSearchLoading ? <Text style={styles.searchStatus}>Searching opportunities...</Text> : null}
      {role === "talent" && marketplace.gigSearchError ? <Text style={styles.errorText}>{marketplace.gigSearchError}</Text> : null}
    </View>
  );

  function openAllGigs() {
    const shouldResetResults = hasGigQuery || gigQueryWasActive.current;
    gigQueryWasActive.current = false;
    setSearch("");
    setActiveGigFilterKey("");
    if (shouldResetResults) void marketplace.searchGigs({});
    onNavigateTab("gigs");
  }

  if (inboxOpen) {
    return (
      <NotificationInboxScreen
        notifications={marketplace.notifications}
        unreadCount={marketplace.unreadCount}
        connected={marketplace.notificationSocketConnected}
        error={notificationError}
        onBack={() => setInboxOpen(false)}
        onSelect={(notification) => void handleNotificationPress(notification)}
      />
    );
  }

  if (selectedTalent || talentDetailLoading || talentDetailError) {
    return (
      <TalentDetailScreen
        talent={selectedTalent}
        role={role}
        currentUser={currentUser}
        token={token}
        availableGigs={marketplace.myGigs.filter((gig) => gig.status === "open")}
        loading={talentDetailLoading}
        error={talentDetailError}
        onInvitationSent={() => void marketplace.refresh()}
        onBack={() => {
          setSelectedTalent(null);
          setSelectedTalentSummary(null);
          setTalentDetailError(null);
        }}
        onRetry={() => {
          if (selectedTalentSummary) void openTalentDetail(selectedTalentSummary);
        }}
      />
    );
  }

  return (
    <Screen>
      <TopBar
        unreadCount={marketplace.unreadCount}
        onNotificationPress={() => setInboxOpen(true)}
        workspaceLabel={role === "client" ? "Organizer" : "Talent"}
        onWorkspacePress={onWorkspacePress}
      />

      <LinearGradient colors={roleSummary.heroColors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.heroCard}>
        <Text style={styles.heroEyebrow}>{roleSummary.eyebrow}</Text>
        <Text style={styles.heroTitle}>{roleSummary.heroTitle}</Text>
        <Text style={styles.heroBody}>{roleSummary.heroBody}</Text>
        <View style={styles.heroStats}>
          {roleSummary.heroStats.map((item) => (
            <View key={item.label} style={styles.metricPill}>
              <Text style={styles.metricValue}>{item.value}</Text>
              <Text style={styles.metricLabel}>{item.label}</Text>
            </View>
          ))}
        </View>
        <PrimaryButton
          label={roleSummary.heroCta}
          onPress={() => {
            if (role === "client") {
              onNavigateTab("gigs");
              return;
            }
            onNavigateTab("profile");
          }}
        />
      </LinearGradient>

      {role === "client" ? searchPanel : null}

      <View style={styles.section}>
        <SectionHeader
          title={role === "client" && hasTalentQuery ? "Talent search results" : roleSummary.featuredTitle}
        />
        {role === "client" ? (
          <FilterDropdown
            options={skillFilterOptions}
            visibleOptions={skillFilterOptions.slice(1, 3)}
            selectedKey={activeCategoryId}
            onChange={setActiveCategoryId}
            headerLabel="Filter by skill"
            menuTitle="All skills"
            countLabel={`${talents.length} shown`}
          />
        ) : null}
        {talents.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.horizontalList}>
            {talents.map((talent) => (
              <TalentCard
                key={talent.id}
                name={talent.display_name || talent.stage_name || talent.username}
                imageUri={talent.profile_image_url}
                title={talent.primary_category?.name ? `${talent.primary_category.name} ready for live bookings` : "Creative talent ready for live bookings"}
                city={talent.city || talent.region || "Ghana"}
                rate={formatRate(talent.fixed_price_min, talent.fixed_price_max)}
                rating={Number(talent.average_rating || 0)}
                jobs={talent.booking_count}
                verified={Boolean(talent.is_featured)}
                tags={[
                  talent.primary_category?.name ?? "Talent",
                  talent.region || "Live",
                  talent.years_of_experience ? `${talent.years_of_experience} yrs` : "Available",
                ]}
                onPress={() => {
                  void openTalentDetail(talent);
                }}
              />
            ))}
          </ScrollView>
        ) : (
          <Text style={styles.emptyText}>
            {search.trim() || activeCategoryId
              ? "No talents match these filters yet."
              : role === "talent"
                ? "No other talents are available yet."
                : "No talents available yet."}
          </Text>
        )}
      </View>

      {role === "talent" ? (
        <View style={styles.section}>
          <SectionHeader
            title={roleSummary.gigsTitle}
            action={hasOpenGigs ? "View all" : undefined}
            onActionPress={hasOpenGigs ? openAllGigs : undefined}
          />
          {hasOpenGigs ? (
            <>
              {searchPanel}
              <View style={styles.gigList}>
                {gigs.map((gig) => (
                  <Pressable key={gig.id} onPress={() => onOpenGig?.(gig.id)}>
                    <GigCard
                      title={gig.title}
                      venue={[gig.city, gig.region].filter(Boolean).join(", ")}
                      timing={formatEventMoment(gig.event_date, gig.start_time)}
                      budget={formatBudget(gig.currency_code, gig.budget_min, gig.budget_max)}
                      urgency={gig.is_urgent ? "Urgent" : gig.availability_label}
                      roles={gig.required_categories.map((item) => item.name)}
                      metaLabel="Tap to view opportunity details."
                    />
                  </Pressable>
                ))}
                {!gigs.length ? (
                  <Text style={styles.emptyText}>No opportunities match these filters yet.</Text>
                ) : null}
                {hasGigQuery && marketplace.gigsNextPage ? (
                  <SecondaryButton
                    label={marketplace.loadingMoreGigs ? "Loading opportunities..." : "Load more opportunities"}
                    disabled={marketplace.loadingMoreGigs}
                    onPress={() => void marketplace.loadMoreGigs()}
                  />
                ) : null}
              </View>
            </>
          ) : (
            <Text style={styles.emptyText}>No gigs available.</Text>
          )}
        </View>
      ) : null}

    </Screen>
  );
}

function NotificationInboxScreen({
  notifications,
  unreadCount,
  connected,
  error,
  onBack,
  onSelect,
}: {
  notifications: NotificationItem[];
  unreadCount: number;
  connected: boolean;
  error: string | null;
  onBack: () => void;
  onSelect: (notification: NotificationItem) => void;
}) {
  const newNotifications = notifications.filter((notification) => !notification.read_at);
  const earlierNotifications = notifications.filter((notification) => Boolean(notification.read_at));
  const renderNotification = (notification: NotificationItem) => (
    <Pressable
      key={notification.id}
      onPress={() => onSelect(notification)}
      style={({ pressed }) => [styles.notificationPressable, pressed ? styles.notificationPressed : undefined]}
    >
      <View style={[styles.notificationRow, !notification.read_at ? styles.notificationUnread : undefined]}>
        <View style={styles.notificationIcon}>
          <MaterialCommunityIcons name={getNotificationIcon(notification.type, notification.read_at)} size={19} color={theme.semanticColors.primary} />
        </View>
        <View style={styles.notificationCopy}>
          <View style={styles.notificationTitleRow}>
            <Text style={styles.notificationTitle} numberOfLines={1}>{notification.title}</Text>
            {!notification.read_at ? <View style={styles.notificationUnreadDot} /> : null}
          </View>
          <Text style={styles.notificationBody} numberOfLines={2}>{notification.body}</Text>
          <Text style={styles.notificationMeta}>{formatTimeAgo(notification.created_at)}</Text>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={18} color={theme.semanticColors.textMuted} />
      </View>
    </Pressable>
  );

  return (
    <SafeAreaView edges={["top", "bottom"]} style={styles.notificationScreen}>
      <View style={[styles.modalHeader, styles.notificationHeader]}>
        <View>
          <Text style={styles.modalTitle}>Notification inbox</Text>
          <Text style={styles.modalSubtitle}>Unread {unreadCount} • {connected ? "Live" : "Reconnecting"}</Text>
        </View>
        <Pressable onPress={onBack} style={styles.detailBackButton} accessibilityRole="button" accessibilityLabel="Back to discovery">
          <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.notificationList}>
        <View style={styles.notificationSummaryCard}>
          <View style={styles.notificationSummaryCopy}>
            <Text style={styles.notificationSummaryTitle}>{unreadCount > 0 ? `${unreadCount} new update${unreadCount === 1 ? "" : "s"}` : "You're all caught up"}</Text>
            <Text style={styles.notificationSummaryBody}>
              {unreadCount > 0 ? "Tap an update to open the related booking, gig, or conversation." : "We'll keep your latest activity here."}
            </Text>
          </View>
          <View style={[styles.notificationConnectionPill, connected ? styles.notificationConnectionLive : styles.notificationConnectionOffline]}>
            <View style={styles.notificationConnectionDot} />
            <Text style={styles.notificationConnectionLabel}>{connected ? "Live" : "Reconnecting"}</Text>
          </View>
        </View>
        {notifications.length === 0 ? <Text style={styles.emptyText}>No activity yet.</Text> : null}
        {newNotifications.length > 0 ? (
          <View style={styles.notificationGroup}>
            <Text style={styles.notificationSectionTitle}>New</Text>
            {newNotifications.map(renderNotification)}
          </View>
        ) : null}
        {earlierNotifications.length > 0 ? (
          <View style={styles.notificationGroup}>
            <Text style={styles.notificationSectionTitle}>Earlier</Text>
            {earlierNotifications.map(renderNotification)}
          </View>
        ) : null}
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function getNotificationIcon(type: string, readAt: string | null): "bell-outline" | "bell-ring-outline" | "calendar-check-outline" | "account-arrow-right-outline" | "briefcase-check-outline" {
  if (!readAt) {
    if (type.includes("booking")) return "calendar-check-outline";
    if (type.includes("invitation")) return "account-arrow-right-outline";
    return "bell-ring-outline";
  }
  if (type.includes("booking")) return "briefcase-check-outline";
  if (type.includes("invitation")) return "account-arrow-right-outline";
  return "bell-outline";
}

function formatRate(min?: string | null, max?: string | null) {
  if (min && max) {
    return `GHS ${Number(min).toLocaleString()} - ${Number(max).toLocaleString()}`;
  }
  if (min) {
    return `From GHS ${Number(min).toLocaleString()}`;
  }
  if (max) {
    return `Up to GHS ${Number(max).toLocaleString()}`;
  }
  return "Rate on request";
}

function formatPhone(phone: string) {
  const normalized = phone.replace(/[^\d+]/g, "");
  if (normalized.startsWith("233") && !normalized.startsWith("+")) return `+${normalized}`;
  if (normalized.startsWith("0") && normalized.length === 10) return `+233 ${normalized.slice(1)}`;
  return phone;
}

function TalentDetailScreen({
  talent,
  role,
  currentUser,
  token,
  availableGigs,
  loading,
  error,
  onBack,
  onRetry,
  onInvitationSent,
}: {
  talent: TalentDetailItem | null;
  role: UserRole;
  currentUser: UserSummary;
  token: string;
  availableGigs: GigListItem[];
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onRetry: () => void;
  onInvitationSent: () => void;
}) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [selectedGigId, setSelectedGigId] = useState<string | null>(null);
  const [inviteNote, setInviteNote] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSubmitting, setInviteSubmitting] = useState(false);
  const [invitationStatuses, setInvitationStatuses] = useState<Record<string, string>>({});
  const [invitationStatusLoading, setInvitationStatusLoading] = useState(false);
  const [portfolioOpen, setPortfolioOpen] = useState(false);
  const [selectedPortfolioMedia, setSelectedPortfolioMedia] = useState<TalentMediaItem | null>(null);
  const availableGigIds = availableGigs.map((gig) => gig.id).join(",");
  const lockedInvitationStatuses = ["invited", "invite_accepted"];
  const inviteableGigs = availableGigs.filter(
    (gig) => gig.is_available !== false && !lockedInvitationStatuses.includes(invitationStatuses[gig.id] || ""),
  );
  const selectedGigUnavailable = Boolean(
    selectedGigId && availableGigs.some((gig) => gig.id === selectedGigId && gig.is_available === false),
  );
  const pendingInvitationCount = Object.values(invitationStatuses).filter((status) => status === "invited").length;
  const acceptedInvitationCount = Object.values(invitationStatuses).filter((status) => status === "invite_accepted").length;

  useEffect(() => {
    if (role !== "client" || !talent?.user_id || !availableGigs.length) {
      setInvitationStatuses({});
      return;
    }

    let cancelled = false;
    setInvitationStatusLoading(true);
    void Promise.all(availableGigs.map((gig) => api.gigDetail(token, gig.id)))
      .then((details) => {
        if (cancelled) return;
        const nextStatuses: Record<string, string> = {};
        details.forEach((detail) => {
          const interest = detail.interests.find((item) => item.talent_id === talent.user_id);
          if (interest) nextStatuses[detail.id] = interest.status;
        });
        setInvitationStatuses(nextStatuses);
      })
      .catch(() => {
        if (!cancelled) setInvitationStatuses({});
      })
      .finally(() => {
        if (!cancelled) setInvitationStatusLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [availableGigIds, availableGigs, role, talent?.user_id, token]);

  // Keep hooks above this branch so opening media never changes hook order.
  if (selectedPortfolioMedia) {
    return <TalentPortfolioMediaScreen media={selectedPortfolioMedia} onBack={() => setSelectedPortfolioMedia(null)} />;
  }

  function invitationStatusLabel(status?: string) {
    if (status === "invited") return "Invitation pending";
    if (status === "invite_accepted") return "Invitation accepted";
    if (status === "declined") return "Invitation declined";
    if (status === "shortlisted") return "Talent shortlisted";
    if (status === "interested") return "Talent showed interest";
    return "";
  }

  if (inviteOpen) {
    return (
      <Screen>
        <View style={styles.detailScreen}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={styles.modalTitle}>Invite to opportunity</Text>
              <Text style={styles.modalSubtitle}>Select the gig you want this talent to consider.</Text>
            </View>
            <Pressable
              onPress={() => setInviteOpen(false)}
              style={styles.detailBackButton}
              accessibilityRole="button"
              accessibilityLabel="Back to talent profile"
            >
              <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.inviteModalContent} keyboardShouldPersistTaps="handled">
            <View style={styles.inviteTalentSummary}>
              <ProfileAvatar
                label={talent?.display_name || talent?.stage_name || talent?.username || "Talent"}
                imageUri={talent?.profile_image_url}
                size={52}
                borderRadius={26}
              />
              <View style={styles.inviteTalentCopy}>
                <Text style={styles.inviteTalentName}>{talent?.display_name || talent?.stage_name || talent?.username}</Text>
                <Text style={styles.detailMeta}>The talent will receive this invitation in their gig responses.</Text>
              </View>
            </View>
            <Text style={styles.inviteLabel}>Open opportunity gigs</Text>
            <View style={styles.inviteGigList}>
              {availableGigs.map((gig) => {
                const selected = selectedGigId === gig.id;
                const invitationStatus = invitationStatuses[gig.id];
                const gigUnavailable = gig.is_available === false;
                const invitationLocked = gigUnavailable || lockedInvitationStatuses.includes(invitationStatus || "");
                return (
                  <Pressable
                    key={gig.id}
                    onPress={invitationLocked ? undefined : () => setSelectedGigId(gig.id)}
                    style={[styles.inviteGigCard, selected ? styles.inviteGigCardActive : undefined, invitationLocked ? styles.inviteGigCardLocked : undefined]}
                  >
                    <View style={styles.inviteGigCopy}>
                      <Text style={styles.inviteGigTitle}>{gig.title}</Text>
                      <Text style={styles.inviteGigMeta}>{gig.event_date} • {[gig.city, gig.region].filter(Boolean).join(", ")}</Text>
                      {gigUnavailable ? (
                        <Text style={styles.invitationStatusText}>{gig.availability_label || "Unavailable for new invitations"}</Text>
                      ) : invitationStatus ? (
                        <Text style={styles.invitationStatusText}>{invitationStatusLabel(invitationStatus)}</Text>
                      ) : null}
                    </View>
                    <MaterialCommunityIcons
                      name={invitationLocked ? "lock-check-outline" : selected ? "check-circle" : "circle-outline"}
                      size={22}
                      color={invitationLocked ? theme.colors.gold[600] : selected ? theme.colors.teal[600] : theme.semanticColors.textMuted}
                    />
                  </Pressable>
                );
              })}
            </View>
            {!availableGigs.length ? <Text style={styles.detailMeta}>Create an open opportunity gig before inviting this talent.</Text> : null}
            {invitationStatusLoading ? <Text style={styles.detailMeta}>Checking this talent's invitation history...</Text> : null}
            <TextField
              label="Message (optional)"
              value={inviteNote}
              onChangeText={setInviteNote}
              placeholder="Tell the talent why you think they fit this opportunity."
              multiline
            />
            {inviteError ? <Text style={styles.errorText}>{inviteError}</Text> : null}
            <PrimaryButton
              label={inviteSubmitting ? "Sending invitation..." : "Send invitation"}
              disabled={
                inviteSubmitting
                || invitationStatusLoading
                || !selectedGigId
                || !talent
                || selectedGigUnavailable
                || lockedInvitationStatuses.includes(selectedGigId ? invitationStatuses[selectedGigId] || "" : "")
              }
              onPress={() => {
                if (!selectedGigId || !talent) return;
                void (async () => {
                  setInviteSubmitting(true);
                  setInviteError(null);
                  try {
                    await api.inviteTalentToGig(token, selectedGigId, {
                      talent_id: talent.user_id,
                      note: inviteNote.trim() || undefined,
                    });
                    setInvitationStatuses((current) => ({ ...current, [selectedGigId]: "invited" }));
                    onInvitationSent();
                    setInviteOpen(false);
                    setInviteNote("");
                  } catch (caught) {
                    setInviteError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to send this invitation.");
                  } finally {
                    setInviteSubmitting(false);
                  }
                })();
              }}
            />
          </ScrollView>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View style={styles.detailHeader}>
        <Pressable onPress={onBack} style={styles.detailBackButton}>
          <MaterialCommunityIcons name="arrow-left" size={20} color={theme.semanticColors.textPrimary} />
        </Pressable>
        <Text style={styles.detailHeaderTitle}>Talent profile</Text>
      </View>

      {loading ? (
        <View style={styles.detailLoading}>
          <ActivityIndicator size="large" color={theme.semanticColors.primary} />
          <Text style={styles.detailLoadingText}>Loading profile...</Text>
        </View>
      ) : error || !talent ? (
        <View style={styles.detailEmpty}>
          <MaterialCommunityIcons name="account-alert-outline" size={42} color={theme.semanticColors.primary} />
          <Text style={styles.detailEmptyTitle}>Profile unavailable</Text>
          <Text style={styles.detailEmptyBody}>{error || "This talent profile could not be found."}</Text>
          <PrimaryButton label="Try again" onPress={onRetry} />
        </View>
      ) : (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.detailContent}>
          <LinearGradient colors={[theme.colors.ink[800], theme.colors.ink[950]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.detailHero}>
            <ProfileAvatar
              label={talent.display_name || talent.stage_name || talent.username}
              imageUri={talent.profile_image_url}
              size={104}
              borderRadius={52}
              style={styles.detailAvatar}
            />
            <Text style={styles.detailName}>{talent.display_name || talent.stage_name || talent.username}</Text>
            <Text style={styles.detailRole}>{talent.primary_category?.name || "Creative talent"}</Text>
            <Text style={styles.detailLocation}>
              {[talent.city, talent.region].filter(Boolean).join(", ") || "Location not set"}
            </Text>
            <View style={styles.detailStatsRow}>
              <View style={styles.detailStat}>
                <Text style={styles.detailStatValue}>{Number(talent.average_rating || 0).toFixed(1)}</Text>
                <Text style={styles.detailStatLabel}>Rating</Text>
              </View>
              <View style={styles.detailStat}>
                <Text style={styles.detailStatValue}>{talent.booking_count}</Text>
                <Text style={styles.detailStatLabel}>Bookings</Text>
              </View>
              <View style={styles.detailStat}>
                <Text style={styles.detailStatValue}>{talent.years_of_experience || 0}</Text>
                <Text style={styles.detailStatLabel}>Years</Text>
              </View>
            </View>
          </LinearGradient>

          {role === "client" ? (
            <View style={styles.detailActionCard}>
              <View style={styles.detailActionCopy}>
                <Text style={styles.detailSectionTitle}>Interested in working together?</Text>
                <Text style={styles.detailMeta}>Choose one of your open opportunity gigs and send a focused invitation.</Text>
              </View>
              {pendingInvitationCount || acceptedInvitationCount ? (
                <View style={styles.invitationSentCard}>
                  <MaterialCommunityIcons name="check-circle-outline" size={20} color={theme.semanticColors.primary} />
                  <View style={styles.invitationSentCopy}>
                    <Text style={styles.invitationSentTitle}>
                      {acceptedInvitationCount ? "Invitation accepted" : "Invitation pending"}
                    </Text>
                    <Text style={styles.detailMeta}>
                      {acceptedInvitationCount
                        ? "This talent accepted an invitation and is ready for the booking conversation."
                        : `${pendingInvitationCount} invitation${pendingInvitationCount === 1 ? "" : "s"} waiting for the talent to confirm.`}
                    </Text>
                  </View>
                </View>
              ) : null}
              <PrimaryButton
                label="Invite to opportunity"
                onPress={() => {
                  setInviteError(null);
                  setSelectedGigId(inviteableGigs[0]?.id ?? null);
                  setInviteOpen(true);
                }}
                disabled={inviteableGigs.length === 0 || invitationStatusLoading}
              />
              {inviteableGigs.length === 0 ? (
                <Text style={styles.detailMeta}>
                  {availableGigs.length
                    ? "No open gigs are currently available for a new invitation. Gigs in booking or with an existing invitation are locked."
                    : "Create an open opportunity gig before inviting this talent."}
                </Text>
              ) : null}
            </View>
          ) : null}

          <View style={styles.detailSectionCard}>
            <Text style={styles.detailSectionTitle}>About this talent</Text>
            <Text style={styles.detailBody}>{talent.profile.bio || talent.bio || "No bio has been added yet."}</Text>
          </View>

          <View style={styles.detailSectionCard}>
            <Text style={styles.detailSectionTitle}>Skills and event experience</Text>
            <View style={styles.detailChips}>
              {talent.skills.length > 0 ? talent.skills.map((skill) => (
                <View key={skill.id} style={styles.detailChip}>
                  <Text style={styles.detailChipLabel}>{skill.name}</Text>
                </View>
              )) : <Text style={styles.detailBody}>No skills added yet.</Text>}
            </View>
            {talent.event_types.length > 0 ? (
              <Text style={styles.detailMeta}>Experienced with {talent.event_types.map((item) => item.name).join(", ")}</Text>
            ) : null}
          </View>

          <View style={styles.detailSectionCard}>
            <Text style={styles.detailSectionTitle}>Engagement details</Text>
            <Text style={styles.detailMeta}>Typical rate: {formatRate(talent.fixed_price_min, talent.fixed_price_max)}</Text>
            <Text style={styles.detailMeta}>Response time: {talent.response_time_minutes || "Not specified"} minutes</Text>
            <Text style={styles.detailMeta}>Portfolio samples: {talent.media.length}</Text>
          </View>

          <View style={styles.detailSectionCard}>
            <Text style={styles.detailSectionTitle}>Portfolio</Text>
            <Text style={styles.detailMeta}>Browse and open this talent's uploaded work.</Text>
            <View style={styles.portfolioButton}>
              <SecondaryButton
                label={portfolioOpen ? "Hide portfolio" : `View portfolio${talent.media.length ? ` (${talent.media.length})` : ""}`}
                onPress={() => setPortfolioOpen((current) => !current)}
              />
            </View>
          </View>

          {portfolioOpen ? (
            <View style={styles.detailSectionCard}>
              {talent.media.length ? (
                <View style={styles.mediaList}>
                  {talent.media.map((media) => (
                    <Pressable
                      key={media.id}
                      onPress={() => setSelectedPortfolioMedia(media)}
                      style={styles.mediaRow}
                    >
                      <View style={styles.mediaIcon}>
                        <MaterialCommunityIcons
                          name={media.media_type === "video" ? "play-circle-outline" : media.media_type === "audio" ? "waveform" : "image-outline"}
                          size={19}
                          color={theme.semanticColors.primary}
                        />
                      </View>
                      <View style={styles.mediaCopy}>
                        <Text style={styles.mediaTitle} numberOfLines={1}>{media.title || `${media.media_type} sample`}</Text>
                        <Text style={styles.detailMeta}>{media.processing_status === "ready" ? "Ready to view" : "Processing"}</Text>
                      </View>
                      <MaterialCommunityIcons name="chevron-right" size={20} color={theme.semanticColors.textMuted} />
                    </Pressable>
                  ))}
                </View>
              ) : <Text style={styles.detailBody}>This talent has not uploaded portfolio samples yet.</Text>}
            </View>
          ) : null}

          {talent.contact && (talent.contact.phone || talent.contact.email) ? (
            <View style={styles.detailSectionCard}>
              <Text style={styles.detailSectionTitle}>Contact details</Text>
              {talent.contact.phone ? <Text style={styles.detailMeta}>Phone: {talent.contact.phone}</Text> : null}
              {talent.contact.email ? <Text style={styles.detailMeta}>Email: {talent.contact.email}</Text> : null}
            </View>
          ) : null}
        </ScrollView>
      )}

    </Screen>
  );
}

function formatBudget(currencyCode: string, min?: string | null, max?: string | null) {
  if (min && max) {
    return `${currencyCode} ${Number(min).toLocaleString()} - ${Number(max).toLocaleString()}`;
  }
  if (min) {
    return `From ${currencyCode} ${Number(min).toLocaleString()}`;
  }
  if (max) {
    return `Up to ${currencyCode} ${Number(max).toLocaleString()}`;
  }
  return "Budget open";
}

function TalentPortfolioMediaScreen({ media, onBack }: { media: TalentMediaItem; onBack: () => void }) {
  const mediaUrl = media.file_url || media.storage_url;
  const mediaReady = media.processing_status === "ready" && Boolean(mediaUrl);

  return (
    <Screen>
      <View style={styles.portfolioMediaScreen}>
        <View style={styles.portfolioMediaHeader}>
          <Pressable onPress={onBack} style={styles.detailBackButton} accessibilityRole="button" accessibilityLabel="Back to talent portfolio">
            <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
          </Pressable>
          <View style={styles.portfolioMediaHeaderCopy}>
            <Text style={styles.portfolioMediaEyebrow}>Talent portfolio</Text>
            <Text style={styles.portfolioMediaHeaderTitle}>In-app preview</Text>
          </View>
        </View>
        <ScrollView contentContainerStyle={styles.portfolioMediaContent} showsVerticalScrollIndicator={false}>
          <View style={styles.portfolioMediaFrame}>
            {mediaReady && media.media_type === "image" ? (
              <Image source={{ uri: mediaUrl }} style={styles.portfolioMediaImage} resizeMode="contain" />
            ) : mediaReady && media.media_type === "video" ? (
              <PortfolioVideoPlayer uri={mediaUrl} />
            ) : mediaReady && media.media_type === "audio" ? (
              <PortfolioAudioPlayer uri={mediaUrl} />
            ) : (
              <View style={styles.portfolioMediaUnavailable}>
                <MaterialCommunityIcons
                  name={media.media_type === "video" ? "play-circle-outline" : media.media_type === "audio" ? "waveform" : "image-outline"}
                  size={54}
                  color={theme.semanticColors.textOnDark}
                />
                <Text style={styles.portfolioMediaUnavailableLabel}>
                  {media.processing_status === "pending" ? "This sample is still processing." : "This sample is not ready for preview."}
                </Text>
              </View>
            )}
          </View>
          <View style={styles.portfolioMediaInfoCard}>
            <View style={styles.portfolioMediaTypePill}>
              <Text style={styles.portfolioMediaTypeLabel}>{media.media_type.toUpperCase()}</Text>
            </View>
            <Text style={styles.portfolioMediaTitle}>{media.title || "Portfolio sample"}</Text>
            <Text style={styles.portfolioMediaDescription}>{media.description || "No description added for this sample."}</Text>
            <Text style={styles.portfolioMediaStatus}>{media.processing_status === "ready" ? "Ready to view in the app" : formatPortfolioStatus(media.processing_status)}</Text>
            {mediaUrl ? (
              <Text style={styles.portfolioMediaSourceNote}>
                Uploaded media stays inside the app. Hosted webpage links may still open externally.
              </Text>
            ) : null}
            {mediaUrl && !mediaReady ? (
              <SecondaryButton label="Open source link" onPress={() => void Linking.openURL(mediaUrl)} />
            ) : null}
          </View>
        </ScrollView>
      </View>
    </Screen>
  );
}

function PortfolioVideoPlayer({ uri }: { uri: string }) {
  const player = useVideoPlayer(uri, (videoPlayer) => {
    videoPlayer.loop = false;
  });

  return <VideoView player={player} style={styles.portfolioMediaPlayer} nativeControls contentFit="contain" />;
}

function PortfolioAudioPlayer({ uri }: { uri: string }) {
  const player = useAudioPlayer(uri);
  const status = useAudioPlayerStatus(player);

  return (
    <View style={styles.portfolioAudioPlayer}>
      <MaterialCommunityIcons name="music-circle" size={64} color={theme.semanticColors.textOnDark} />
      <Text style={styles.portfolioMediaUnavailableLabel}>Audio portfolio sample</Text>
      <Pressable
        onPress={() => (status.playing ? player.pause() : player.play())}
        style={styles.portfolioAudioButton}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? "Pause audio sample" : "Play audio sample"}
      >
        <MaterialCommunityIcons name={status.playing ? "pause" : "play"} size={21} color={theme.semanticColors.textOnDark} />
        <Text style={styles.portfolioAudioButtonLabel}>{status.playing ? "Pause" : "Play"}</Text>
      </Pressable>
    </View>
  );
}

function formatPortfolioStatus(value: TalentMediaItem["processing_status"]) {
  if (value === "ready") return "Ready to view";
  if (value === "pending") return "Processing";
  return "Preview unavailable";
}

function formatEventMoment(date: string, startTime?: string | null) {
  return startTime ? `${date} at ${startTime.slice(0, 5)}` : date;
}

function formatTimeAgo(timestamp: string) {
  const then = new Date(timestamp).getTime();
  const now = Date.now();
  const diffMinutes = Math.max(1, Math.round((now - then) / 60000));
  if (diffMinutes < 60) return `${diffMinutes} min ago`;
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} hr ago`;
  return `${Math.round(diffHours / 24)} day ago`;
}

const styles = StyleSheet.create({
  detailHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingTop: theme.spacing[2],
  },
  detailBackButton: {
    width: 42,
    height: 42,
    borderRadius: theme.radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  detailHeaderTitle: {
    fontFamily: theme.typography.fontFamily.display,
    fontSize: theme.typography.size["2xl"],
    color: theme.semanticColors.textPrimary,
  },
  detailContent: {
    gap: theme.spacing[4],
    paddingBottom: theme.spacing[8],
  },
  detailScreen: {
    minHeight: 700,
    backgroundColor: theme.semanticColors.background,
    gap: theme.spacing[4],
  },
  detailHero: {
    alignItems: "center",
    borderRadius: theme.radius.xl,
    padding: theme.spacing[6],
    gap: theme.spacing[2],
    ...theme.shadows.floating,
  },
  detailAvatar: {
    borderWidth: 3,
    borderColor: theme.colors.gold[400],
  },
  detailName: {
    marginTop: theme.spacing[2],
    fontFamily: theme.typography.fontFamily.display,
    fontSize: theme.typography.size["2xl"],
    color: theme.semanticColors.textOnDark,
    textAlign: "center",
  },
  detailRole: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.md,
    color: theme.colors.gold[300],
  },
  detailLocation: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textOnDarkMuted,
  },
  detailStatsRow: {
    width: "100%",
    flexDirection: "row",
    gap: theme.spacing[2],
    marginTop: theme.spacing[3],
  },
  detailStat: {
    flex: 1,
    alignItems: "center",
    paddingVertical: theme.spacing[3],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surfaceOnDark,
  },
  detailStatValue: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textOnDark,
  },
  detailStatLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textOnDarkMuted,
  },
  detailSectionCard: {
    gap: theme.spacing[3],
    padding: theme.spacing[4],
    borderRadius: theme.radius.xl,
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  detailActionCard: {
    gap: theme.spacing[3],
    padding: theme.spacing[4],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.warningSoft,
    borderWidth: 1,
    borderColor: theme.colors.gold[300],
  },
  detailActionCopy: {
    gap: theme.spacing[2],
  },
  detailSectionTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  detailBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.md,
    lineHeight: theme.typography.lineHeight.md,
    color: theme.semanticColors.textSecondary,
  },
  detailMeta: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  detailChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  detailChip: {
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.stone[100],
  },
  detailChipLabel: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  detailLoading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
  },
  detailLoadingText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textSecondary,
  },
  detailEmpty: {
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
    paddingVertical: theme.spacing[10],
  },
  detailEmptyTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.xl,
    color: theme.semanticColors.textPrimary,
  },
  detailEmptyBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textSecondary,
    textAlign: "center",
  },
  heroCard: {
    overflow: "hidden",
    borderRadius: theme.radius.lg,
    padding: theme.spacing[5],
    gap: theme.spacing[3],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  heroEyebrow: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.7,
  },
  heroTitle: {
    maxWidth: 310,
    fontFamily: theme.typography.fontFamily.display,
    fontSize: theme.typography.size["2xl"],
    lineHeight: theme.typography.lineHeight["2xl"],
    color: theme.semanticColors.textPrimary,
  },
  heroBody: {
    maxWidth: 300,
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  heroStats: {
    flexDirection: "row",
    gap: theme.spacing[2],
  },
  metricPill: {
    flex: 1,
    borderRadius: theme.radius.lg,
    padding: theme.spacing[2],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  metricValue: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.xl,
    lineHeight: theme.typography.lineHeight.xl,
    color: theme.semanticColors.textPrimary,
  },
  metricLabel: {
    marginTop: theme.spacing[1],
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  searchCard: {
    position: "relative",
    zIndex: 30,
    elevation: 30,
    overflow: "visible",
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surface,
    padding: theme.spacing[4],
    gap: theme.spacing[4],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  searchTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  searchInput: {
    height: theme.layout.inputHeight,
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surfaceMuted,
    paddingHorizontal: theme.spacing[4],
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  searchStatus: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  categoryFilterGroup: {
    gap: theme.spacing[2],
  },
  categoryFilterLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  categoryFilters: {
    gap: theme.spacing[2],
    paddingRight: theme.spacing[4],
  },
  categoryFilter: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.colors.stone[100],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  categoryFilterActive: {
    backgroundColor: theme.semanticColors.primary,
    borderColor: theme.semanticColors.primary,
  },
  categoryFilterText: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  categoryFilterTextActive: {
    color: theme.semanticColors.textOnDark,
  },
  emptyText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textSecondary,
  },
  section: {
    position: "relative",
    zIndex: 1,
    gap: theme.spacing[4],
  },
  portfolioButton: {
    width: "100%",
  },
  horizontalList: {
    gap: theme.spacing[3],
    paddingRight: theme.spacing[4],
  },
  gigList: {
    gap: theme.spacing[3],
  },
  errorText: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.danger,
  },
  inviteModalContent: {
    gap: theme.spacing[4],
    paddingBottom: theme.spacing[8],
  },
  inviteTalentSummary: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[4],
    borderRadius: theme.radius.xl,
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  inviteTalentCopy: {
    flex: 1,
    gap: theme.spacing[1],
  },
  inviteTalentName: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  inviteLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  inviteGigList: {
    gap: theme.spacing[2],
  },
  inviteGigCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[4],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  inviteGigCardActive: {
    backgroundColor: theme.semanticColors.infoSoft,
    borderColor: theme.colors.teal[400],
  },
  inviteGigCardLocked: {
    backgroundColor: theme.semanticColors.warningSoft,
    borderColor: theme.colors.gold[300],
    opacity: 0.88,
  },
  inviteGigCopy: {
    flex: 1,
    gap: theme.spacing[1],
  },
  inviteGigTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  inviteGigMeta: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
  },
  invitationStatusText: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.colors.gold[600],
  },
  modalScreen: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
    padding: theme.layout.screenPadding,
    gap: theme.spacing[4],
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: theme.spacing[3],
    paddingBottom: theme.spacing[4],
    borderBottomWidth: 1,
    borderBottomColor: theme.semanticColors.borderSoft,
  },
  modalTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size["2xl"],
    color: theme.semanticColors.textPrimary,
  },
  modalSubtitle: {
    marginTop: theme.spacing[1],
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  notificationList: {
    gap: theme.spacing[2],
    padding: theme.layout.screenPadding,
    paddingBottom: theme.spacing[6],
  },
  notificationScreen: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
  },
  notificationHeader: {
    paddingHorizontal: theme.layout.screenPadding,
  },
  notificationSummaryCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: theme.spacing[3],
    borderRadius: theme.radius.xl,
    padding: theme.spacing[3],
    backgroundColor: theme.semanticColors.infoSoft,
    borderWidth: 1,
    borderColor: theme.colors.teal[300],
  },
  notificationSummaryCopy: {
    flex: 1,
    gap: theme.spacing[1],
  },
  notificationSummaryTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  notificationSummaryBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.xs,
    color: theme.semanticColors.textSecondary,
  },
  notificationConnectionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[2],
    paddingVertical: 5,
  },
  notificationConnectionLive: {
    backgroundColor: theme.semanticColors.surface,
  },
  notificationConnectionOffline: {
    backgroundColor: theme.semanticColors.warningSoft,
  },
  notificationConnectionDot: {
    width: 6,
    height: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.teal[500],
  },
  notificationConnectionLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.primary,
  },
  notificationGroup: {
    gap: theme.spacing[1],
  },
  notificationSectionTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.7,
  },
  notificationPressable: {
    borderRadius: theme.radius.xl,
  },
  notificationPressed: {
    opacity: 0.78,
  },
  notificationRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
    borderRadius: theme.radius.lg,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: 10,
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  notificationIcon: {
    width: 30,
    height: 30,
    borderRadius: theme.radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.semanticColors.infoSoft,
  },
  notificationCopy: {
    flex: 1,
    gap: 2,
  },
  notificationTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  notificationUnreadDot: {
    width: 6,
    height: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.semanticColors.primary,
  },
  notificationUnread: {
    borderColor: theme.colors.gold[300],
    backgroundColor: theme.semanticColors.warningSoft,
  },
  notificationTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    lineHeight: 18,
    color: theme.semanticColors.textPrimary,
  },
  notificationBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: 18,
    color: theme.semanticColors.textSecondary,
  },
  notificationMeta: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    lineHeight: 14,
    color: theme.semanticColors.textMuted,
  },
  invitationSentCard: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
    padding: theme.spacing[3],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.infoSoft,
    borderWidth: 1,
    borderColor: theme.colors.teal[300],
  },
  invitationSentCopy: {
    flex: 1,
    gap: theme.spacing[1],
  },
  invitationSentTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.primary,
  },
  mediaList: {
    gap: theme.spacing[2],
  },
  mediaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[3],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surfaceMuted,
  },
  mediaIcon: {
    width: 34,
    height: 34,
    borderRadius: theme.radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.semanticColors.infoSoft,
  },
  mediaCopy: {
    flex: 1,
    gap: theme.spacing[1],
  },
  mediaTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  portfolioMediaScreen: {
    flex: 1,
    gap: theme.spacing[4],
  },
  portfolioMediaHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingBottom: theme.spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: theme.semanticColors.borderSoft,
  },
  portfolioMediaHeaderCopy: {
    flex: 1,
    gap: 2,
  },
  portfolioMediaEyebrow: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.primary,
    textTransform: "uppercase",
    letterSpacing: 0.8,
  },
  portfolioMediaHeaderTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  portfolioMediaContent: {
    gap: theme.spacing[4],
    paddingBottom: theme.spacing[8],
  },
  portfolioMediaFrame: {
    minHeight: 260,
    borderRadius: theme.radius.xl,
    overflow: "hidden",
    backgroundColor: theme.colors.ink[950],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  portfolioMediaImage: {
    width: "100%",
    height: 360,
  },
  portfolioMediaPlayer: {
    width: "100%",
    height: 300,
  },
  portfolioMediaUnavailable: {
    minHeight: 260,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[5],
  },
  portfolioMediaUnavailableLabel: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textOnDark,
    textAlign: "center",
  },
  portfolioAudioPlayer: {
    minHeight: 260,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[5],
  },
  portfolioAudioButton: {
    minWidth: 118,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[2],
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[4],
    paddingVertical: theme.spacing[3],
    backgroundColor: theme.semanticColors.primary,
  },
  portfolioAudioButtonLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textOnDark,
  },
  portfolioMediaInfoCard: {
    gap: theme.spacing[3],
    padding: theme.spacing[4],
    borderRadius: theme.radius.xl,
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  portfolioMediaTypePill: {
    alignSelf: "flex-start",
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[1],
    backgroundColor: theme.semanticColors.infoSoft,
  },
  portfolioMediaTypeLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.primary,
    letterSpacing: 0.8,
  },
  portfolioMediaTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  portfolioMediaDescription: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  portfolioMediaStatus: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.primary,
  },
  portfolioMediaSourceNote: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textMuted,
  },
});
