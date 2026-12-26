import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { AppState, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { UserRole } from "../AppShell";
import { useMarketplaceData } from "../hooks/useMarketplaceData";
import { BookingItem, BookingPaymentSummary, DisputeItem, PaystackMobileMoneyPayment, ReviewItem, UserSummary } from "../services/api/types";
import { api } from "../services/api";
import { ApiError } from "../services/api/client";
import { BookingCard } from "../components/BookingCard";
import { AppModal } from "../components/AppModal";
import { FilterDropdown } from "../components/FilterDropdown";
import { PageHeader } from "../components/PageHeader";
import { PrimaryButton } from "../components/PrimaryButton";
import { Screen } from "../components/Screen";
import { SecondaryButton } from "../components/SecondaryButton";
import { ModalSurface } from "../components/ModalSurface";
import { TextField } from "../components/TextField";
import { theme } from "../theme/theme";

type BookingsScreenProps = {
  role: UserRole;
  currentUser: UserSummary;
  token: string;
  onExit: () => void;
  onSignOut: () => void;
  onNavigateTab: (tab: "discover" | "gigs" | "messages" | "bookings") => void;
  focusedConversationId: string | null;
  setFocusedConversationId: (conversationId: string | null) => void;
  focusedBookingId: string | null;
  setFocusedBookingId: (bookingId: string | null) => void;
  onWorkspacePress?: () => void;
  onStackedDetailChange?: (open: boolean) => void;
  marketplace: ReturnType<typeof useMarketplaceData>;
};

type ClientBookingFilterKey = "pending" | "active" | "countered" | "awaiting_deposit" | "confirmed" | "closed";
type TalentBookingFilterKey = "requests" | "active" | "closed";
type MobileMoneyProvider = "mtn" | "atl" | "vod";

export function BookingsScreen({
  role,
  currentUser,
  token,
  marketplace,
  onNavigateTab,
  focusedBookingId,
  setFocusedBookingId,
  onWorkspacePress,
  onStackedDetailChange,
}: BookingsScreenProps) {
  const bookings = marketplace.bookings;
  type ClientTabOption = {
    key: ClientBookingFilterKey;
    label: string;
  };
  const clientTabOptions = useMemo(
    (): ClientTabOption[] => [
      { key: "pending", label: "Requests" },
      { key: "active", label: "All active" },
      { key: "countered", label: "Contracts" },
      { key: "awaiting_deposit", label: "Awaiting deposit" },
      { key: "confirmed", label: "Confirmed" },
      { key: "closed", label: "Closed" },
    ],
    [],
  );
  const [clientStatusTab, setClientStatusTab] = useState<(typeof clientTabOptions)[number]["key"]>("active");
  const clientActiveBookings = useMemo(
    () => bookings.filter((booking) => !["cancelled", "completed"].includes(getEffectiveBookingStatus(booking))),
    [bookings],
  );
  const clientClosedBookings = useMemo(
    () => bookings.filter((booking) => ["cancelled", "completed"].includes(getEffectiveBookingStatus(booking))),
    [bookings],
  );
  const clientVisibleBookings = useMemo(() => {
    switch (clientStatusTab) {
      case "active":
        return clientActiveBookings;
      case "pending":
        return bookings.filter((booking) => getEffectiveBookingStatus(booking) === "pending");
      case "countered":
        return bookings.filter((booking) => getEffectiveBookingStatus(booking) === "countered");
      case "awaiting_deposit":
        return bookings.filter((booking) => getEffectiveBookingStatus(booking) === "awaiting_deposit");
      case "confirmed":
        return bookings.filter((booking) => getEffectiveBookingStatus(booking) === "confirmed");
      case "closed":
        return clientClosedBookings;
      default:
        return clientActiveBookings;
    }
  }, [bookings, clientActiveBookings, clientClosedBookings, clientStatusTab]);
  const talentTabOptions = useMemo(
    () => [
      { key: "requests" as const, label: "Requests" },
      { key: "active" as const, label: "All active" },
      { key: "closed" as const, label: "Closed" },
    ],
    [],
  );
  const [talentStatusTab, setTalentStatusTab] = useState<TalentBookingFilterKey>("requests");
  const talentRequestBookings = useMemo(
    () => bookings.filter((booking) => ["pending", "countered"].includes(getEffectiveBookingStatus(booking))),
    [bookings],
  );
  const talentActiveBookings = useMemo(
    () => bookings.filter((booking) => !["pending", "countered", "cancelled", "completed"].includes(getEffectiveBookingStatus(booking))),
    [bookings],
  );
  const talentClosedBookings = useMemo(
    () => bookings.filter((booking) => ["cancelled", "completed"].includes(getEffectiveBookingStatus(booking))),
    [bookings],
  );
  const talentVisibleBookings = useMemo(() => {
    switch (talentStatusTab) {
      case "active":
        return talentActiveBookings;
      case "closed":
        return talentClosedBookings;
      default:
        return talentRequestBookings;
    }
  }, [talentActiveBookings, talentClosedBookings, talentRequestBookings, talentStatusTab]);
  const visibleBookings = role === "talent" ? talentVisibleBookings : clientVisibleBookings;
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [selectedBookingSnapshot, setSelectedBookingSnapshot] = useState<BookingItem | null>(null);
  const [actionOpen, setActionOpen] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeType, setDisputeType] = useState<DisputeItem["dispute_type"]>("other");
  const [disputeDescription, setDisputeDescription] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [activeActionForm, setActiveActionForm] = useState<"accept" | "counteroffer" | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [loadingSelectedBooking, setLoadingSelectedBooking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [paymentSummary, setPaymentSummary] = useState<BookingPaymentSummary | null>(null);
  const [paymentFlowOpen, setPaymentFlowOpen] = useState(false);
  const [paymentFlowType, setPaymentFlowType] = useState<"deposit" | "balance" | "full">("deposit");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [mobileMoneyProvider, setMobileMoneyProvider] = useState<MobileMoneyProvider>("mtn");
  const [mobileMoneyPhone, setMobileMoneyPhone] = useState(currentUser.phone || "");
  const [mobileMoneyPayment, setMobileMoneyPayment] = useState<PaystackMobileMoneyPayment | null>(null);
  const [mobileMoneySubmitting, setMobileMoneySubmitting] = useState(false);
  const [mobileMoneyError, setMobileMoneyError] = useState<string | null>(null);
  const [paystackCheckout, setPaystackCheckout] = useState<{
    paymentType: "deposit" | "balance" | "full";
    amount: string;
    authorizationUrl: string;
    reference: string;
  } | null>(null);
  const [loadingPaymentSummary, setLoadingPaymentSummary] = useState(false);
  const [bookingReviews, setBookingReviews] = useState<ReviewItem[]>([]);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [form, setForm] = useState({
    quotedAmount: "",
    depositAmount: "",
    balanceAmount: "",
    counterAmount: "",
    counterNotes: "",
  });
  const selectedBooking = useMemo(
    () => selectedBookingSnapshot ?? bookings.find((item) => item.id === selectedBookingId) ?? null,
    [bookings, selectedBookingId, selectedBookingSnapshot],
  );
  const latestOffer = selectedBooking?.latest_offer ?? null;
  const effectiveStatus = selectedBooking ? getEffectiveBookingStatus(selectedBooking) : null;
  const offerHistory = useMemo(
    () => [...(selectedBooking?.offer_history ?? [])].sort((left, right) => right.created_at.localeCompare(left.created_at)),
    [selectedBooking?.offer_history],
  );
  const latestOfferByCurrentUser = latestOffer?.proposed_by_id === currentUser.id;
  const acceptTerms = useMemo(() => buildAcceptTerms(selectedBooking, latestOffer), [selectedBooking, latestOffer]);
  const isAssignedTalent = role === "talent" && selectedBooking?.talent.id === currentUser.id;
  const isBookingParticipant = selectedBooking ? [selectedBooking.client_id, selectedBooking.talent.id].includes(currentUser.id) : false;
  const canRespondToInitialRequest = Boolean(isAssignedTalent && effectiveStatus === "pending" && !latestOffer);
  const canRespondToCounteroffer = Boolean(isBookingParticipant && effectiveStatus === "countered" && latestOffer && !latestOfferByCurrentUser);
  const negotiationCanRespond = Boolean(canRespondToInitialRequest || canRespondToCounteroffer);
  const waitingForOtherParty = Boolean(effectiveStatus === "countered" && latestOfferByCurrentUser);
  const talentWaitingFallback = Boolean(role === "talent" && effectiveStatus === "countered" && !negotiationCanRespond);
  const talentCanTrack = role === "talent" && Boolean(selectedBooking) && !negotiationCanRespond;
  const isClientRespondingToCounteroffer = role === "client" && canRespondToCounteroffer;
  const myReview = useMemo(
    () => bookingReviews.find((review) => review.reviewer_id === currentUser.id) ?? null,
    [bookingReviews, currentUser.id],
  );
  const reviewCounterpartLabel = selectedBooking ? (role === "client" ? selectedBooking.talent.username : selectedBooking.client.username) : "";

  useEffect(() => {
    if (!focusedBookingId) return;
    const exists = bookings.some((booking) => booking.id === focusedBookingId);
    if (exists) {
      void openBooking(focusedBookingId);
      setFocusedBookingId(null);
    }
  }, [bookings, focusedBookingId, setFocusedBookingId]);

  useEffect(() => {
    void marketplace.refreshBookings();
  }, [marketplace.refreshBookings]);

  useEffect(() => {
    if (!selectedBookingId) return;
    const latestBooking = bookings.find((booking) => booking.id === selectedBookingId);
    if (!latestBooking) return;
    setSelectedBookingSnapshot((current) => {
      if (!current || current.id !== latestBooking.id || latestBooking.updated_at > current.updated_at) {
        return latestBooking;
      }
      return current;
    });
  }, [bookings, selectedBookingId]);

  useEffect(() => {
    if (!actionOpen || !selectedBookingId || !selectedBookingSnapshot) return;
    const latestBooking = bookings.find((booking) => booking.id === selectedBookingId);
    if (!latestBooking || latestBooking.updated_at <= selectedBookingSnapshot.updated_at) return;
    void refreshBookingPaymentState(selectedBookingId);
  }, [actionOpen, bookings, selectedBookingId, selectedBookingSnapshot]);

  useEffect(() => {
    if (!selectedBooking || !actionOpen || getEffectiveBookingStatus(selectedBooking) !== "completed") {
      setBookingReviews([]);
      return;
    }
    void api
      .bookingReviews(token, selectedBooking.id)
      .then(setBookingReviews)
      .catch((caught) => {
        setReviewError(caught instanceof ApiError ? caught.message : "Unable to load reviews right now.");
      });
  }, [actionOpen, selectedBooking, token]);

  useEffect(() => {
    onStackedDetailChange?.(actionOpen || paymentFlowOpen || historyOpen || disputeOpen || activeActionForm !== null);
    return () => onStackedDetailChange?.(false);
  }, [actionOpen, activeActionForm, disputeOpen, historyOpen, onStackedDetailChange, paymentFlowOpen]);

  useEffect(() => {
    if (!selectedBooking || !actionOpen) return;
    void (async () => {
      setLoadingPaymentSummary(true);
      try {
        const summary = await api.bookingPaymentSummary(token, selectedBooking.id);
        setPaymentSummary(summary);
      } catch (caught) {
        setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to load payment summary.");
      } finally {
        setLoadingPaymentSummary(false);
      }
    })();
  }, [actionOpen, selectedBooking, token]);

  useEffect(() => {
    if (!actionOpen || !selectedBookingId || !paystackCheckout) return;
    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState !== "active") return;
      void refreshBookingPaymentState(selectedBookingId);
    });
    return () => subscription.remove();
  }, [actionOpen, paystackCheckout, selectedBookingId, token]);

  useEffect(() => {
    if (!paymentFlowOpen || !mobileMoneyPayment || !selectedBookingId) return;
    if (!["pay_offline", "pending", "processing"].includes(mobileMoneyPayment.status)) return;
    const interval = setInterval(() => {
      void refreshMobileMoneyPayment();
    }, 8000);
    return () => clearInterval(interval);
  }, [mobileMoneyPayment?.provider_reference, mobileMoneyPayment?.status, paymentFlowOpen, selectedBookingId]);

  return (
    <Screen>
      {!actionOpen ? <>
      <PageHeader
        title="Bookings"
        body={
          role === "client"
            ? "Track requests, deposits, confirmations, and event handoffs in one place."
            : "Review booking requests, payment milestones, and event commitments in one place."
        }
        workspaceLabel={role === "client" ? "Organizer" : "Talent"}
        onWorkspacePress={onWorkspacePress}
      />

      {bookings.length === 0 ? (
        <View style={styles.section}>
          <Text style={styles.emptyTitle}>No booking activity yet</Text>
          <Text style={styles.helperText}>Accepted, confirmed, and completed bookings will appear here once a booking is ready.</Text>
        </View>
      ) : <View style={styles.section}>
        <FilterDropdown
          options={role === "client" ? clientTabOptions : talentTabOptions}
          selectedKey={role === "client" ? clientStatusTab : talentStatusTab}
          onChange={(key) => {
            if (role === "client") setClientStatusTab(key as ClientTabOption["key"]);
            else setTalentStatusTab(key as TalentBookingFilterKey);
          }}
          countLabel={`${visibleBookings.length} shown`}
          headerLabel="Browse bookings"
          menuTitle="All booking statuses"
        />
        <View style={styles.list}>
          {visibleBookings.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => {
                void openBooking(item.id);
              }}
            >
              <BookingCard
                title={item.title}
                counterpart={role === "client" ? item.talent.username : item.city || "Client booking"}
                date={item.start_time ? `${item.event_date} at ${item.start_time.slice(0, 5)}` : item.event_date}
                amount={`${item.currency_code} ${Number(item.quoted_amount || item.budget_max || item.budget_min || 0).toLocaleString()}`}
                status={getBookingCardStatusLabel(getEffectiveBookingStatus(item))}
                eyebrow={role === "talent" ? getBookingCardEyebrow(getEffectiveBookingStatus(item)) : undefined}
                highlight={role === "talent" && ["pending", "countered"].includes(getEffectiveBookingStatus(item))}
              />
            </Pressable>
          ))}
          {marketplace.error ? <Text style={styles.error}>{marketplace.error}</Text> : null}
          {role === "talent" && visibleBookings.length === 0 ? <Text style={styles.helperText}>No bookings in this status right now.</Text> : null}
          {role === "client" && visibleBookings.length === 0 ? (
            <Text style={styles.helperText}>No bookings in this status right now.</Text>
          ) : null}
        </View>
      </View>}

      </> : null}

      {paymentFlowOpen && selectedBooking ? (
        <PaymentFlowScreen
          booking={selectedBooking}
          paymentType={paymentFlowType}
          provider={mobileMoneyProvider}
          phone={mobileMoneyPhone}
          payment={mobileMoneyPayment}
          submitting={mobileMoneySubmitting}
          error={mobileMoneyError}
          onBack={() => setPaymentFlowOpen(false)}
          onProviderChange={setMobileMoneyProvider}
          onPhoneChange={setMobileMoneyPhone}
          amount={paymentAmount}
          onAmountChange={setPaymentAmount}
          onSubmit={() => {
            void handleMobileMoneyCharge();
          }}
          onCheckStatus={() => {
            void refreshMobileMoneyPayment();
          }}
          onRestart={() => {
            setMobileMoneyPayment(null);
            setMobileMoneyError(null);
          }}
          onUseSecureCheckout={() => {
            setPaymentFlowOpen(false);
            void handlePaystackPayment(paymentFlowType, paymentAmount);
          }}
          onDone={() => {
            setPaymentFlowOpen(false);
            setMobileMoneyPayment(null);
          }}
        />
      ) : null}
      {actionOpen && !paymentFlowOpen && activeActionForm === null && !historyOpen ? (
        <View style={styles.detailScreen}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {role === "talent" && negotiationCanRespond ? "Booking request" : "Booking actions"}
            </Text>
            <Pressable onPress={() => setActionOpen(false)} style={styles.detailBackButton} accessibilityRole="button" accessibilityLabel="Back to bookings">
              <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
            </Pressable>
          </View>
          {selectedBooking ? (
            <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalForm}>
              <View style={styles.summaryCard}>
                <Text style={styles.summaryTitle}>{selectedBooking.title}</Text>
                <Text style={styles.summaryCounterpart}>
                  {role === "client"
                    ? `Talent: ${selectedBooking.talent.username}`
                    : `Client: ${selectedBooking.client.username}`}
                </Text>
                <Text style={styles.summaryMeta}>
                  {selectedBooking.event_date}
                  {selectedBooking.start_time ? ` at ${selectedBooking.start_time.slice(0, 5)}` : ""}
                </Text>
                <Text style={styles.summaryMeta}>
                  {selectedBooking.venue_name || selectedBooking.city}, {selectedBooking.region}
                </Text>
              </View>
              <View style={styles.timelineCard}>
                <Text style={styles.sectionMiniTitle}>Booking timeline</Text>
                {buildTimeline(effectiveStatus ?? selectedBooking.status).map((step) => (
                  <View key={step.label} style={styles.timelineRow}>
                    <View style={[styles.timelineDot, step.active ? styles.timelineDotActive : undefined]} />
                    <Text style={[styles.timelineLabel, step.active ? styles.timelineLabelActive : undefined]}>{step.label}</Text>
                  </View>
                ))}
              </View>
              {role === "talent" && !(effectiveStatus === "countered" && latestOffer) ? (
                <View style={styles.decisionSummaryCard}>
                  <Text style={styles.decisionSummaryLabel}>Booking status</Text>
                  <Text style={styles.decisionSummaryValue}>{getBookingDisplayStatusLabel(effectiveStatus ?? selectedBooking.status)}</Text>
                  <Text style={styles.decisionSummaryBody}>{getTalentBookingStatusCopy(effectiveStatus ?? selectedBooking.status)}</Text>
                </View>
              ) : null}
              {latestOffer ? (
                <View style={styles.latestOfferCard}>
                  <Text style={styles.latestOfferLabel}>
                    {effectiveStatus === "countered"
                      ? "Counteroffer in review"
                      : latestOfferByCurrentUser
                        ? "Your latest counteroffer"
                        : "Latest counteroffer"}
                  </Text>
                  {effectiveStatus === "countered" ? (
                    <Text style={styles.latestOfferStatusValue}>Countered</Text>
                  ) : null}
                  <Text style={styles.latestOfferAmount}>
                    {formatMoney(selectedBooking.currency_code, latestOffer.amount)}
                  </Text>
                  <Text style={styles.latestOfferBody}>
                    {effectiveStatus === "countered"
                      ? latestOfferByCurrentUser
                        ? "You sent the latest counteroffer. The other party needs to respond before you can send another one."
                        : role === "client"
                          ? "The talent has proposed a new amount for this booking. Review it before you accept, decline, or send a new counteroffer."
                          : "The client has responded with a counteroffer. Review it before you accept, decline, or continue negotiating."
                      : latestOfferByCurrentUser
                        ? "You sent the latest counteroffer. The other party needs to respond before you can send another one."
                        : "Review the latest counteroffer before deciding whether to accept, decline, or send a new counteroffer."}
                  </Text>
                  <Text style={styles.latestOfferNote}>
                    {latestOffer.notes ? `Note: ${latestOffer.notes}` : "No note was added to this counteroffer."}
                  </Text>
                  <Text style={styles.paymentHint}>
                    {formatStatusLabel(latestOffer.status)} • {formatTimestamp(latestOffer.created_at)}
                  </Text>
                </View>
              ) : null}
              <Pressable
                onPress={() => setHistoryOpen(true)}
                style={styles.historyLinkWrap}
              >
                <View style={styles.historyLinkButton}>
                  <Text style={styles.historyLink}>View counteroffer history</Text>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={16}
                    color={theme.semanticColors.primary}
                  />
                </View>
              </Pressable>
              <View style={styles.paymentCard}>
                <Text style={styles.sectionMiniTitle}>Payment summary</Text>
                <View style={styles.fundsStatePill}>
                  <MaterialCommunityIcons name="shield-lock-outline" size={16} color={theme.colors.gold[600]} />
                  <Text style={styles.fundsStateText}>
                    {formatFundsState(paymentSummary?.funds_state ?? "awaiting_payment")}
                  </Text>
                </View>
                <Text style={styles.paymentLine}>Quoted: {formatMoney(selectedBooking.currency_code, paymentSummary?.quoted_amount || selectedBooking.quoted_amount || selectedBooking.budget_max || selectedBooking.budget_min)}</Text>
                <Text style={styles.paymentLine}>
                  Deposit: {formatMoney(selectedBooking.currency_code, paymentSummary?.deposit_paid)} paid of {formatMoney(selectedBooking.currency_code, paymentSummary?.deposit_amount || selectedBooking.deposit_amount)}
                </Text>
                <Text style={styles.paymentLine}>
                  Balance: {formatMoney(selectedBooking.currency_code, paymentSummary?.balance_paid)} paid of {formatMoney(selectedBooking.currency_code, paymentSummary?.balance_amount || selectedBooking.balance_amount)}
                </Text>
                <Text style={styles.paymentLine}>Total paid: {formatMoney(selectedBooking.currency_code, paymentSummary?.total_paid)}</Text>
                <Text style={styles.paymentLine}>Outstanding: {formatMoney(selectedBooking.currency_code, paymentSummary?.outstanding_amount)}</Text>
                <Text style={styles.payoutContractText}>
                  Talent payout transfers require a net amount of at least GHS 1.00 after platform fees. Smaller payouts remain held until they can be settled.
                </Text>
                {paymentSummary?.refund_due_amount && Number(paymentSummary.refund_due_amount) > 0 ? (
                  <Text style={styles.paymentLine}>Refund due: {formatMoney(selectedBooking.currency_code, paymentSummary.refund_due_amount)}</Text>
                ) : null}
                {paymentSummary?.talent_compensation_amount && Number(paymentSummary.talent_compensation_amount) > 0 ? (
                  <Text style={styles.paymentLine}>Talent compensation: {formatMoney(selectedBooking.currency_code, paymentSummary.talent_compensation_amount)}</Text>
                ) : null}
                {paymentSummary?.balance_due_at ? (
                  <Text style={styles.paymentHint}>Balance due by {formatTimestamp(paymentSummary.balance_due_at)}</Text>
                ) : null}
                {paymentSummary?.next_step ? <Text style={styles.paymentNextStep}>{paymentSummary.next_step}</Text> : null}
                {paymentSummary?.settlement_requires_manual_allocation ? (
                  <Text style={styles.paymentHint}>
                    Support review is required before this mixed refund and compensation can be released.
                  </Text>
                ) : null}
                {role === "talent" ? (
                  <>
                    {paymentSummary?.payouts?.length ? (
                      <>
                        <Text style={styles.paymentLine}>
                          Talent payout: {formatMoney(selectedBooking.currency_code, paymentSummary.payouts[0].net_amount)}
                        </Text>
                        <Text style={styles.paymentHint}>
                          Payout status: {formatStatusLabel(paymentSummary.payouts[0].status)}. Your wallet updates after the payment service confirms the transfer.
                        </Text>
                      </>
                    ) : (
                      <>
                        <Text style={styles.paymentLine}>Estimated talent payout: {formatMoney(selectedBooking.currency_code, paymentSummary?.projected_payout_amount)}</Text>
                        <Text style={styles.paymentHint}>The estimate becomes payable after the event, organizer completion confirmation, and successful payment settlement.</Text>
                      </>
                    )}
                  </>
                ) : null}
                {loadingPaymentSummary ? <Text style={styles.paymentHint}>Refreshing payment summary...</Text> : null}
              </View>
              {role === "client" && ["awaiting_deposit", "confirmed", "in_progress"].includes(effectiveStatus ?? "") ? (
                <View style={styles.paymentActionsCard}>
                  <Text style={styles.sectionMiniTitle}>Payment and completion</Text>
                  <Text style={styles.helperText}>
                    Pay securely through Musician's Arena. After the service is delivered and the event has ended, confirm completion here so the talent payout can be released.
                  </Text>
                  {loadingPaymentSummary ? <Text style={styles.paymentHint}>Checking available payment actions...</Text> : null}
                  {!loadingPaymentSummary && paymentSummary?.can_pay_deposit ? (
                    <PrimaryButton
                      label="Pay deposit"
                      disabled={submitting}
                      onPress={() => {
                        openPaymentFlow("deposit");
                      }}
                    />
                  ) : null}
                  {!loadingPaymentSummary && paymentSummary?.can_pay_balance ? (
                    <PrimaryButton
                      label="Pay balance"
                      disabled={submitting}
                      onPress={() => {
                        openPaymentFlow("balance");
                      }}
                    />
                  ) : null}
                  {!loadingPaymentSummary && paymentSummary && !paymentSummary.can_pay_deposit && !paymentSummary.can_pay_balance && paymentSummary.outstanding_amount === "0.00" ? (
                    <Text style={styles.paymentHint}>Payment is complete. The completion confirmation will appear after the scheduled event ends.</Text>
                  ) : null}
                  {paystackCheckout ? (
                    <View style={styles.checkoutPendingCard}>
                      <View style={styles.checkoutPendingHeader}>
                        <MaterialCommunityIcons name="lock-check-outline" size={18} color={theme.colors.teal[600]} />
                        <Text style={styles.checkoutPendingTitle}>Payment ready</Text>
                      </View>
                      <Text style={styles.checkoutPendingAmount}>
                        {formatMoney(selectedBooking.currency_code, paystackCheckout.amount)} · {paystackCheckout.paymentType === "deposit" ? "Deposit" : "Balance"}
                      </Text>
                      <Text style={styles.checkoutPendingBody}>
                        Your payment is prepared inside the app. Continue to secure checkout to complete authentication, then return here and verify the payment.
                      </Text>
                      <SecondaryButton
                        label="Continue to secure payment"
                        onPress={() => {
                          void openPaystackCheckout();
                        }}
                      />
                      <PrimaryButton
                        label={submitting ? "Verifying..." : "I've completed payment"}
                        onPress={() => {
                          void handleVerifyPaystackPayment();
                        }}
                      />
                    </View>
                  ) : null}
                  {!loadingPaymentSummary && paymentSummary?.can_confirm_completion ? (
                    <PrimaryButton
                      label="Confirm service delivered"
                      onPress={() => {
                        void handleBookingAction("complete");
                      }}
                    />
                  ) : null}
                  {!loadingPaymentSummary && !paymentSummary?.can_confirm_completion && effectiveStatus && ["confirmed", "in_progress"].includes(effectiveStatus) && paymentSummary?.outstanding_amount === "0.00" ? (
                    <Text style={styles.paymentHint}>Completion confirmation becomes available after the scheduled event ends.</Text>
                  ) : null}
                </View>
              ) : null}
              {effectiveStatus === "completed" ? (
                <View style={styles.reviewCard}>
                  <Text style={styles.sectionMiniTitle}>Rate this experience</Text>
                  {myReview ? (
                    <View style={styles.myReviewSummary}>
                      <View style={styles.starRow}>
                        {[1, 2, 3, 4, 5].map((value) => (
                          <MaterialCommunityIcons
                            key={value}
                            name={value <= myReview.rating ? "star" : "star-outline"}
                            size={20}
                            color={theme.colors.gold[500]}
                          />
                        ))}
                      </View>
                      {myReview.comment ? <Text style={styles.helperText}>{myReview.comment}</Text> : null}
                      <Text style={styles.paymentHint}>You reviewed this booking on {formatTimestamp(myReview.created_at)}.</Text>
                    </View>
                  ) : (
                    <>
                      <Text style={styles.helperText}>
                        Share how working with {reviewCounterpartLabel} went. Your rating helps others choose with confidence.
                      </Text>
                      <SecondaryButton
                        label="Leave a review"
                        onPress={() => {
                          setReviewRating(0);
                          setReviewComment("");
                          setReviewError(null);
                          setReviewOpen(true);
                        }}
                      />
                    </>
                  )}
                </View>
              ) : null}
              {role === "talent" && (waitingForOtherParty || talentWaitingFallback || talentCanTrack) ? (
                <View style={styles.offerDecisionCard}>
                  <Text style={styles.sectionMiniTitle}>Current next step</Text>
                  <Text style={styles.helperText}>
                    {waitingForOtherParty || talentWaitingFallback
                      ? "Your counteroffer has been sent. The other party can now accept it, reject it, or respond with a new counteroffer."
                      : getTalentBookingStatusCopy(effectiveStatus ?? selectedBooking.status)}
                  </Text>
                </View>
              ) : null}
              {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
              {loadingSelectedBooking ? <Text style={styles.paymentHint}>Refreshing the latest booking status...</Text> : null}
              {!loadingSelectedBooking ? <View style={styles.actionStack}>
                {negotiationCanRespond ? (
                  <>
                    <PrimaryButton
                      label={isClientRespondingToCounteroffer ? "Accept counteroffer" : "Accept booking"}
                      onPress={() => {
                        setActiveActionForm("accept");
                      }}
                    />
                    <SecondaryButton
                      label="Send counteroffer"
                      onPress={() => {
                        setActiveActionForm("counteroffer");
                      }}
                    />
                    <SecondaryButton
                      label={isClientRespondingToCounteroffer ? "Decline counteroffer" : "Reject booking"}
                      onPress={() => {
                        void handleBookingAction("reject");
                      }}
                    />
                  </>
                ) : waitingForOtherParty || talentWaitingFallback ? (
                  <>
                    <SecondaryButton
                      label={role === "talent" ? "Withdraw booking request" : "Cancel booking"}
                      destructive
                      onPress={() => {
                        void handleBookingAction(role === "talent" ? "reject" : "cancel");
                      }}
                    />
                  </>
                ) : role === "client" ? (
                  <>
                    {["pending", "countered", "awaiting_deposit", "confirmed"].includes(effectiveStatus ?? "") ? (
                      <SecondaryButton
                        label="Cancel booking"
                        onPress={() => {
                          void handleBookingAction("cancel");
                        }}
                      />
                    ) : null}
                    {paymentSummary?.can_report_no_show ? (
                      <SecondaryButton
                        label="Report talent no-show"
                        destructive
                        onPress={() => {
                          void handleBookingAction("report_no_show", "talent");
                        }}
                      />
                    ) : null}
                    {effectiveStatus && ["confirmed", "in_progress", "completed"].includes(effectiveStatus) ? (
                      <SecondaryButton
                        label="Report a booking concern"
                        onPress={() => {
                          setActionError(null);
                          setActionOpen(false);
                          setDisputeOpen(true);
                        }}
                      />
                    ) : null}
                  </>
                ) : null}
                {role === "talent" && effectiveStatus === "awaiting_deposit" ? (
                  <SecondaryButton label="Awaiting client deposit" />
                ) : null}
                {role === "talent" && paymentSummary?.can_report_no_show ? (
                  <SecondaryButton
                    label="Report organizer no-show"
                    destructive
                    onPress={() => {
                      void handleBookingAction("report_no_show", "client");
                    }}
                  />
                ) : null}
                <SecondaryButton label="Open messages" onPress={() => onNavigateTab("messages")} />
              </View> : null}
            </ScrollView>
          ) : null}
        </View>
      ) : null}
      {disputeOpen ? (
        <View style={styles.detailScreen}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleWrap}>
              <Text style={styles.modalTitle}>Request booking review</Text>
              <Text style={styles.modalSubtitle}>Support will review the concern before any refund or compensation is released.</Text>
            </View>
            <Pressable
              onPress={() => {
                setDisputeOpen(false);
                setActionOpen(true);
              }}
              style={styles.detailBackButton}
              accessibilityRole="button"
              accessibilityLabel="Back to booking"
            >
              <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalForm}>
            <View style={styles.selectorRow}>
              {(["no_show", "payment", "quality", "misconduct", "other"] as const).map((type) => (
                <Pressable
                  key={type}
                  onPress={() => setDisputeType(type)}
                  style={[styles.selectorChip, disputeType === type ? styles.selectorChipActive : undefined]}
                >
                  <Text style={[styles.selectorChipLabel, disputeType === type ? styles.selectorChipLabelActive : undefined]}>
                    {formatStatusLabel(type)}
                  </Text>
                </Pressable>
              ))}
            </View>
            <TextField
              label="What happened?"
              value={disputeDescription}
              onChangeText={setDisputeDescription}
              multiline
              placeholder="Describe the missed obligation or payment concern."
            />
            {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
            <PrimaryButton
              label={submitting ? "Sending for review..." : "Send for review"}
              onPress={() => {
                void handleCreateDispute();
              }}
            />
          </ScrollView>
        </View>
      ) : null}
      {activeActionForm !== null ? (
        <View style={styles.actionFormOverlay}>
          <View style={styles.actionFormSheet}>
            <View style={styles.actionFormHeader}>
              <Text style={styles.actionFormTitle}>
                {activeActionForm === "accept"
                  ? isClientRespondingToCounteroffer
                    ? "Accept counteroffer"
                    : "Accept booking"
                  : activeActionForm === "counteroffer"
                    ? "Send counteroffer"
                    : ""}
              </Text>
              <Pressable
                onPress={() => {
                  setActiveActionForm(null);
                  setActionOpen(true);
                }}
                style={styles.detailBackButton}
                accessibilityRole="button"
                accessibilityLabel="Close booking form"
              >
                <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
              </Pressable>
            </View>
            {actionError ? <Text style={styles.error}>{actionError}</Text> : null}
            <ScrollView contentContainerStyle={styles.actionFormContent}>
              {activeActionForm === "accept" ? (
                <>
                  <Text style={styles.helperText}>
                    {latestOffer
                      ? "These acceptance terms are based on the latest counteroffer and the existing deposit split."
                      : "These acceptance terms follow the official booking breakdown already set for this booking."}
                  </Text>
                  <View style={styles.payoutContractNote}>
                    <MaterialCommunityIcons name="information-outline" size={18} color={theme.colors.gold[600]} />
                    <Text style={styles.payoutContractText}>
                      Payout requirement: the talent must receive at least GHS 1.00 after platform fees. Amounts below this threshold cannot be transferred.
                    </Text>
                  </View>
                  <TextField label="Quoted amount" value={acceptTerms.quotedAmount} onChangeText={() => undefined} keyboardType="phone-pad" editable={false} />
                  <TextField
                    label="Deposit amount"
                    value={acceptTerms.depositAmount}
                    onChangeText={() => undefined}
                    keyboardType="phone-pad"
                    editable={false}
                    helperText={`Deposit ratio: ${acceptTerms.depositPercentLabel}`}
                  />
                  <TextField label="Balance amount" value={acceptTerms.balanceAmount} onChangeText={() => undefined} keyboardType="phone-pad" editable={false} />
                  <View style={styles.inlineActionRow}>
                    <View style={styles.inlineActionItem}>
                      <PrimaryButton
                        label={submitting ? "Working..." : "Submit acceptance"}
                        onPress={() => {
                          void handleBookingAction("accept");
                        }}
                      />
                    </View>
                    <View style={styles.inlineActionItem}>
                      <SecondaryButton
                        label="Cancel"
                        onPress={() => {
                          setActiveActionForm(null);
                          setActionOpen(true);
                        }}
                      />
                    </View>
                  </View>
                </>
              ) : null}
              {activeActionForm === "counteroffer" ? (
                <>
                  <Text style={styles.helperText}>
                    Propose different terms if you want to negotiate before accepting this booking.
                  </Text>
                  <TextField label="Counteroffer amount" value={form.counterAmount} onChangeText={(value) => setForm((current) => ({ ...current, counterAmount: value }))} keyboardType="phone-pad" />
                  <TextField label="Counteroffer note" value={form.counterNotes} onChangeText={(value) => setForm((current) => ({ ...current, counterNotes: value }))} multiline />
                  <View style={styles.inlineActionRow}>
                    <View style={styles.inlineActionItem}>
                      <PrimaryButton
                        label={submitting ? "Working..." : "Submit counteroffer"}
                        onPress={() => {
                          void handleCounteroffer();
                        }}
                      />
                    </View>
                    <View style={styles.inlineActionItem}>
                      <SecondaryButton
                        label="Cancel"
                        onPress={() => {
                          setActiveActionForm(null);
                          setActionOpen(true);
                        }}
                      />
                    </View>
                  </View>
                </>
              ) : null}
            </ScrollView>
          </View>
        </View>
      ) : null}
      {historyOpen ? (
        <View style={styles.detailScreen}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Counteroffer history</Text>
            <Pressable
              onPress={() => {
                setHistoryOpen(false);
                setActionOpen(true);
              }}
              style={styles.detailBackButton}
              accessibilityRole="button"
              accessibilityLabel="Back to booking"
            >
              <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalForm}>
            <Text style={styles.helperText}>
              Keep track of how the negotiation changed before the final booking decision.
            </Text>
            {offerHistory.length === 0 ? (
              <Text style={styles.helperText}>No counter history available.</Text>
            ) : (
              <View style={styles.offerHistorySection}>
                {offerHistory.map((offer, index) => {
                  const isLatest = latestOffer?.id === offer.id;
                  const isMine = offer.proposed_by_id === currentUser.id;
                  return (
                    <View key={offer.id} style={[styles.offerHistoryItem, isLatest ? styles.offerHistoryItemLatest : undefined]}>
                      <View style={styles.offerHistoryHeader}>
                        <Text style={styles.offerHistoryParty}>
                          {isMine ? "You" : role === "client" ? "Talent" : "Client"}
                        </Text>
                        <Text style={styles.offerHistoryMeta}>
                          Round {offerHistory.length - index} • {formatTimestamp(offer.created_at)}
                        </Text>
                      </View>
                      <Text style={styles.offerHistoryAmount}>
                        {formatMoney(selectedBooking?.currency_code ?? "GHS", offer.amount)}
                      </Text>
                      <Text style={styles.offerHistoryStatus}>
                        {formatStatusLabel(offer.status)}
                        {isLatest ? " • Latest" : ""}
                      </Text>
                      {offer.notes ? <Text style={styles.offerHistoryNote}>{offer.notes}</Text> : null}
                    </View>
                  );
                })}
              </View>
            )}
          </ScrollView>
        </View>
      ) : null}
      <AppModal
        transparent
        animationType="fade"
        visible={reviewOpen}
        onRequestClose={() => setReviewOpen(false)}
      >
        <ModalSurface style={styles.confirmOverlay}>
          <KeyboardAvoidingView
            style={styles.reviewKeyboard}
            behavior={Platform.OS === "ios" ? "padding" : "height"}
          >
            <ScrollView
              contentContainerStyle={styles.confirmScrollContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === "ios" ? "interactive" : "on-drag"}
              automaticallyAdjustKeyboardInsets
            >
              <View style={styles.confirmCard}>
                <Text style={styles.confirmTitle}>Rate {reviewCounterpartLabel}</Text>
                <Text style={styles.confirmBody}>This is shared once you submit and cannot be edited afterward.</Text>
                <View style={styles.starPickerRow}>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <Pressable
                      key={value}
                      onPress={() => setReviewRating(value)}
                      accessibilityLabel={`${value} star${value === 1 ? "" : "s"}`}
                      hitSlop={8}
                    >
                      <MaterialCommunityIcons
                        name={value <= reviewRating ? "star" : "star-outline"}
                        size={32}
                        color={theme.colors.gold[500]}
                      />
                    </Pressable>
                  ))}
                </View>
                <TextField
                  label="Comment (optional)"
                  value={reviewComment}
                  onChangeText={setReviewComment}
                  multiline
                  placeholder="What stood out about this booking?"
                />
                {reviewError ? <Text style={styles.error}>{reviewError}</Text> : null}
                <View style={styles.confirmActions}>
                  <View style={styles.confirmActionItem}>
                    <SecondaryButton label="Cancel" onPress={() => setReviewOpen(false)} />
                  </View>
                  <View style={styles.confirmActionItem}>
                    <PrimaryButton
                      label={reviewSubmitting ? "Submitting..." : "Submit review"}
                      disabled={reviewSubmitting}
                      onPress={() => {
                        void handleSubmitReview();
                      }}
                    />
                  </View>
                </View>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </ModalSurface>
      </AppModal>
    </Screen>
  );

  async function openBooking(bookingId: string) {
    setSelectedBookingId(bookingId);
    setSelectedBookingSnapshot(null);
    setActiveActionForm(null);
    setActionError(null);
    setPaymentSummary(null);
    setPaystackCheckout(null);
    setPaymentFlowOpen(false);
    setMobileMoneyPayment(null);
    setMobileMoneyError(null);
    setLoadingSelectedBooking(true);
    setActionOpen(true);
    try {
      const freshBooking = await api.bookingDetail(token, bookingId);
      setSelectedBookingSnapshot(freshBooking);
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to refresh this booking.");
    } finally {
      setLoadingSelectedBooking(false);
    }
  }

  async function refreshBookingPaymentState(bookingId: string) {
    try {
      const [freshBooking, summary] = await Promise.all([
        api.bookingDetail(token, bookingId),
        api.bookingPaymentSummary(token, bookingId),
      ]);
      setSelectedBookingSnapshot(freshBooking);
      setPaymentSummary(summary);
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to refresh payment status.");
    }
  }

  async function handleSubmitReview() {
    if (!selectedBooking) return;
    if (reviewRating < 1) {
      setReviewError("Choose a star rating before submitting.");
      return;
    }
    setReviewSubmitting(true);
    setReviewError(null);
    try {
      const review = await api.createBookingReview(token, selectedBooking.id, {
        rating: reviewRating,
        comment: reviewComment.trim() || undefined,
      });
      setBookingReviews((current) => [review, ...current]);
      setReviewOpen(false);
    } catch (caught) {
      setReviewError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to submit this review.");
    } finally {
      setReviewSubmitting(false);
    }
  }

  async function handleBookingAction(
    action: "accept" | "reject" | "cancel" | "confirm" | "complete" | "report_no_show",
    noShowParty?: "client" | "talent",
  ) {
    if (!selectedBooking) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const isResponseAction = action === "accept" || action === "reject";
      if (isResponseAction && !negotiationCanRespond) {
        setActiveActionForm(null);
        await marketplace.refresh();
        setActionOpen(true);
        setActionError("This booking is no longer waiting for your response. We refreshed the latest status.");
        return;
      }
      const updatedBooking = await api.bookingAction(token, selectedBooking.id, {
        action,
        no_show_party: noShowParty,
        quoted_amount: action === "accept" ? acceptTerms.quotedAmount : undefined,
        deposit_amount: action === "accept" ? acceptTerms.depositAmount : undefined,
        balance_amount: action === "accept" ? acceptTerms.balanceAmount : undefined,
      });
      setSelectedBookingSnapshot(updatedBooking);
      await marketplace.refresh();
      if (role === "client" && updatedBooking.status === "awaiting_deposit") {
        // Keep the organizer on the payment step after the talent accepts.
        setSelectedBookingId(updatedBooking.id);
        setActionOpen(true);
        await refreshBookingPaymentState(updatedBooking.id);
      } else {
        closeModal();
      }
    } catch (caught) {
      const isResponseAction = action === "accept" || action === "reject";
      const isBookingStateConflict = caught instanceof ApiError && isResponseAction && [400, 403].includes(caught.status);
      if (isBookingStateConflict) {
        setActiveActionForm(null);
        try {
          await marketplace.refresh();
          await refreshBookingPaymentState(selectedBooking.id);
        } catch {
          // Keep the server error visible if the refresh itself cannot complete.
        }
        setActionOpen(true);
        setActionError(`${caught.message} The latest booking status is now shown.`);
      } else {
        setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to update booking.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateDispute() {
    if (!selectedBooking || !disputeDescription.trim()) {
      setActionError("Describe the concern before sending it for review.");
      return;
    }
    setSubmitting(true);
    setActionError(null);
    try {
      await api.createBookingDispute(token, selectedBooking.id, {
        dispute_type: disputeType,
        description: disputeDescription.trim(),
      });
      await marketplace.refresh();
      setDisputeDescription("");
      setDisputeType("other");
      setDisputeOpen(false);
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to send the booking concern.");
    } finally {
      setSubmitting(false);
    }
  }

async function handleCounteroffer() {
    if (!selectedBooking) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await api.bookingCounteroffer(token, selectedBooking.id, {
        amount: form.counterAmount,
        notes: form.counterNotes || undefined,
      });
      await marketplace.refresh();
      setActiveActionForm(null);
      setForm((current) => ({
        ...current,
        counterAmount: "",
        counterNotes: "",
      }));
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to send counteroffer.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordPayment(paymentType: "deposit" | "balance" | "full") {
    if (!selectedBooking) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await api.recordBookingPayment(token, selectedBooking.id, {
        payment_type: paymentType,
      });
      const summary = await api.bookingPaymentSummary(token, selectedBooking.id);
      setPaymentSummary(summary);
      await marketplace.refresh();
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to record payment.");
    } finally {
      setSubmitting(false);
    }
  }

  function openPaymentFlow(paymentType: "deposit" | "balance" | "full") {
    setPaymentFlowType(paymentType);
    const target =
      paymentType === "deposit"
        ? Number(paymentSummary?.deposit_amount || selectedBooking?.deposit_amount || 0) - Number(paymentSummary?.deposit_paid || 0)
        : paymentType === "balance"
          ? Number(paymentSummary?.balance_amount || selectedBooking?.balance_amount || 0) - Number(paymentSummary?.balance_paid || 0)
          : Number(paymentSummary?.quoted_amount || selectedBooking?.quoted_amount || 0) - Number(paymentSummary?.total_paid || 0);
    setPaymentAmount(target > 0 ? formatDecimalInput(target) : "");
    setMobileMoneyPayment(null);
    setMobileMoneyError(null);
    setMobileMoneyPhone(currentUser.phone || "");
    setPaymentFlowOpen(true);
  }

  async function handleMobileMoneyCharge() {
    if (!selectedBooking) return;
    setMobileMoneySubmitting(true);
    setMobileMoneyError(null);
    try {
      const payment = await api.initializePaystackMobileMoneyPayment(token, selectedBooking.id, {
        payment_type: paymentFlowType,
        provider: mobileMoneyProvider,
        phone: mobileMoneyPhone,
        ...(paymentAmount ? { amount: paymentAmount } : {}),
      });
      setMobileMoneyPayment(payment);
      if (payment.status === "success") await refreshBookingPaymentState(selectedBooking.id);
    } catch (caught) {
      setMobileMoneyError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to start mobile-money payment.");
    } finally {
      setMobileMoneySubmitting(false);
    }
  }

  async function refreshMobileMoneyPayment() {
    if (!selectedBooking || !mobileMoneyPayment) return;
    setMobileMoneySubmitting(true);
    setMobileMoneyError(null);
    try {
      const payment = await api.checkPaystackMobileMoneyPayment(token, selectedBooking.id, mobileMoneyPayment.provider_reference);
      setMobileMoneyPayment(payment);
      if (payment.status === "success") await refreshBookingPaymentState(selectedBooking.id);
    } catch (caught) {
      setMobileMoneyError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to refresh payment status.");
    } finally {
      setMobileMoneySubmitting(false);
    }
  }

  async function handlePaystackPayment(paymentType: "deposit" | "balance" | "full", amount: string) {
    if (!selectedBooking) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const checkout = await api.initializePaystackPayment(token, selectedBooking.id, paymentType, amount);
      setPaystackCheckout({
        paymentType: checkout.payment_type,
        amount: checkout.amount,
        authorizationUrl: checkout.authorization_url,
        reference: checkout.provider_reference,
      });
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to prepare secure payment.");
    } finally {
      setSubmitting(false);
    }
  }

  async function openPaystackCheckout() {
    if (!paystackCheckout) return;
    setActionError(null);
    try {
      const canOpen = await Linking.canOpenURL(paystackCheckout.authorizationUrl);
      if (!canOpen) throw new Error("Secure payment is not available on this device right now.");
      await Linking.openURL(paystackCheckout.authorizationUrl);
    } catch (caught) {
      setActionError(caught instanceof Error ? caught.message : "Unable to open secure payment.");
    }
  }

  async function handleVerifyPaystackPayment() {
    if (!selectedBooking || !paystackCheckout) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await api.verifyPaystackPayment(token, selectedBooking.id, paystackCheckout.reference);
      await refreshBookingPaymentState(selectedBooking.id);
      setPaystackCheckout(null);
      await marketplace.refresh();
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to verify payment.");
    } finally {
      setSubmitting(false);
    }
  }

  function closeModal() {
    setActionOpen(false);
    setDisputeOpen(false);
    setHistoryOpen(false);
    setReviewOpen(false);
    setActiveActionForm(null);
    setSelectedBookingId(null);
    setSelectedBookingSnapshot(null);
    setLoadingSelectedBooking(false);
    setPaymentSummary(null);
    setPaystackCheckout(null);
    setPaymentFlowOpen(false);
    setMobileMoneyPayment(null);
    setMobileMoneyError(null);
    setBookingReviews([]);
    setForm({
      quotedAmount: "",
      depositAmount: "",
      balanceAmount: "",
      counterAmount: "",
      counterNotes: "",
    });
  }
}

function PaymentFlowScreen({
  booking,
  paymentType,
  provider,
  phone,
  payment,
  submitting,
  error,
  onBack,
  onProviderChange,
  onPhoneChange,
  amount,
  onAmountChange,
  onSubmit,
  onCheckStatus,
  onRestart,
  onUseSecureCheckout,
  onDone,
}: {
  booking: BookingItem;
  paymentType: "deposit" | "balance" | "full";
  provider: MobileMoneyProvider;
  phone: string;
  payment: PaystackMobileMoneyPayment | null;
  submitting: boolean;
  error: string | null;
  onBack: () => void;
  onProviderChange: (provider: MobileMoneyProvider) => void;
  onPhoneChange: (phone: string) => void;
  amount: string;
  onAmountChange: (amount: string) => void;
  onSubmit: () => void;
  onCheckStatus: () => void;
  onRestart: () => void;
  onUseSecureCheckout: () => void;
  onDone: () => void;
}) {
  const paymentLabel = paymentType === "deposit" ? "deposit" : paymentType === "balance" ? "balance" : "booking";
  const paymentInProgress = payment && ["pay_offline", "pending", "processing"].includes(payment.status);
  const paymentSuccessful = payment?.status === "success";
  const paymentFailed = payment && ["failed", "abandoned", "reversed"].includes(payment.status);

  return (
    <View style={styles.detailScreen}>
      <View style={styles.modalHeader}>
        <View style={styles.modalTitleWrap}>
          <Text style={styles.modalTitle}>Pay {paymentLabel}</Text>
          <Text style={styles.modalSubtitle}>Complete payment securely without leaving Musician's Arena.</Text>
        </View>
        <Pressable onPress={onBack} style={styles.detailBackButton} accessibilityRole="button" accessibilityLabel="Back to booking">
          <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
        </Pressable>
      </View>
      <ScrollView style={styles.modalScroll} contentContainerStyle={styles.paymentFlowContent}>
        <View style={styles.paymentFlowSummaryCard}>
          <Text style={styles.paymentFlowEyebrow}>PAYMENT AMOUNT</Text>
          <Text style={styles.paymentFlowAmount}>{formatMoney(booking.currency_code, payment?.amount || amount || (paymentType === "deposit" ? booking.deposit_amount : paymentType === "balance" ? booking.balance_amount : booking.quoted_amount))}</Text>
          <Text style={styles.paymentFlowTitle}>{booking.title}</Text>
          <Text style={styles.paymentHint}>{paymentType === "deposit" ? "Deposit to secure this booking." : "Remaining balance for this booking."}</Text>
        </View>

        {!payment ? (
          <>
            <View style={styles.paymentFlowSection}>
              <Text style={styles.sectionMiniTitle}>Choose how to pay</Text>
              <View style={styles.paymentMethodRow}>
                <View style={[styles.paymentMethodChip, styles.paymentMethodChipActive]}>
                  <MaterialCommunityIcons name="cellphone-check" size={18} color={theme.semanticColors.primary} />
                  <Text style={styles.paymentMethodChipActiveLabel}>Mobile Money</Text>
                </View>
                <Pressable onPress={onUseSecureCheckout} style={styles.paymentMethodChip}>
                  <MaterialCommunityIcons name="credit-card-outline" size={18} color={theme.semanticColors.textMuted} />
                  <Text style={styles.paymentMethodChipLabel}>Card / other</Text>
                </Pressable>
              </View>
              <Text style={styles.paymentHint}>Mobile Money keeps the payment journey in the app. You will approve the charge on the phone number below.</Text>
            </View>
            <View style={styles.paymentFlowSection}>
              <TextField
                label="Payment amount"
                value={amount}
                onChangeText={onAmountChange}
                placeholder="Enter an amount"
                keyboardType="decimal-pad"
                helperText="You can pay part of this milestone. The remaining amount stays due."
              />
            </View>
            <View style={styles.paymentFlowSection}>
              <Text style={styles.sectionMiniTitle}>Mobile Money provider</Text>
              <View style={styles.providerRow}>
                {([
                  ["mtn", "MTN"],
                  ["atl", "AT / Airtel"],
                  ["vod", "Telecel"],
                ] as const).map(([key, label]) => (
                  <Pressable
                    key={key}
                    onPress={() => onProviderChange(key)}
                    style={[styles.providerChip, provider === key ? styles.providerChipActive : undefined]}
                  >
                    <Text style={[styles.providerChipLabel, provider === key ? styles.providerChipLabelActive : undefined]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
              <TextField
                label="Mobile Money number"
                value={phone}
                onChangeText={onPhoneChange}
                placeholder="055 123 4567"
                keyboardType="phone-pad"
                helperText="Use the number registered with your selected provider."
              />
            </View>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <PrimaryButton label={submitting ? "Requesting approval..." : "Request payment approval"} disabled={submitting} onPress={onSubmit} />
            <SecondaryButton label="Use secure card checkout instead" onPress={onUseSecureCheckout} />
          </>
        ) : (
          <View style={[styles.paymentFlowStatusCard, paymentSuccessful ? styles.paymentFlowStatusSuccess : undefined, paymentFailed ? styles.paymentFlowStatusFailed : undefined]}>
            <View style={styles.paymentFlowStatusHeader}>
              <MaterialCommunityIcons
                name={paymentSuccessful ? "check-circle-outline" : paymentFailed ? "alert-circle-outline" : "cellphone-message"}
                size={22}
                color={paymentSuccessful ? theme.colors.teal[600] : paymentFailed ? theme.colors.ember[600] : theme.colors.gold[600]}
              />
              <Text style={styles.paymentFlowStatusTitle}>
                {paymentSuccessful ? "Payment received" : paymentFailed ? "Payment was not completed" : "Approve on your phone"}
              </Text>
            </View>
            <Text style={styles.paymentFlowStatusBody}>
              {paymentSuccessful
                ? "Your payment has been confirmed and the booking status is being updated."
                : paymentFailed
                  ? "The mobile-money charge did not complete. You can start a new payment attempt or use secure checkout."
                  : payment.display_text || "Check your phone and approve the payment request from your mobile-money provider."}
            </Text>
            {paymentInProgress ? (
              <PrimaryButton label={submitting ? "Checking payment..." : "Check payment status"} disabled={submitting} onPress={onCheckStatus} />
            ) : null}
            {paymentSuccessful ? <PrimaryButton label="Back to booking" onPress={onDone} /> : null}
            {paymentFailed ? (
              <>
                <PrimaryButton label="Try mobile money again" onPress={onRestart} />
                <SecondaryButton label="Use secure card checkout" onPress={onUseSecureCheckout} />
              </>
            ) : null}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function buildAcceptTerms(booking: BookingItem | null, latestOffer: BookingItem["latest_offer"]) {
  const fallback = {
    quotedAmount: "",
    depositAmount: "",
    balanceAmount: "",
    depositPercentLabel: "0%",
  };

  if (!booking) return fallback;

  const officialQuoted = toNumber(booking.quoted_amount) ?? toNumber(booking.budget_max) ?? toNumber(booking.budget_min);
  const officialDeposit = toNumber(booking.deposit_amount);
  const officialBalance = toNumber(booking.balance_amount);
  const depositRatio =
    officialQuoted && officialDeposit !== null && officialQuoted > 0
      ? clampRatio(officialDeposit / officialQuoted)
      : 0.4;

  const quoted = toNumber(latestOffer?.amount) ?? officialQuoted ?? 0;
  if (quoted <= 0) return fallback;

  if (!latestOffer && officialQuoted && officialDeposit !== null && officialBalance !== null) {
    return {
      quotedAmount: formatDecimalInput(officialQuoted),
      depositAmount: formatDecimalInput(officialDeposit),
      balanceAmount: formatDecimalInput(officialBalance),
      depositPercentLabel: formatPercent(officialDeposit / officialQuoted),
    };
  }

  const deposit = roundCurrency(quoted * depositRatio);
  const balance = roundCurrency(quoted - deposit);

  return {
    quotedAmount: formatDecimalInput(quoted),
    depositAmount: formatDecimalInput(deposit),
    balanceAmount: formatDecimalInput(balance),
    depositPercentLabel: formatPercent(depositRatio),
  };
}

function buildTimeline(status: string) {
  const order = ["pending", "countered", "awaiting_deposit", "confirmed", "completed"];
  const currentIndex = order.indexOf(status);
  if (status === "disputed") {
    return [
      { label: "Request created", active: true },
      { label: "Negotiation", active: true },
      { label: "Awaiting deposit", active: true },
      { label: "Confirmed", active: true },
      { label: "Support review", active: true },
    ];
  }
  return [
    { label: "Request created", active: currentIndex >= 0 },
    { label: "Negotiation", active: currentIndex >= 1 },
    { label: "Awaiting deposit", active: currentIndex >= 2 },
    { label: "Confirmed", active: currentIndex >= 3 },
    { label: "Completed", active: currentIndex >= 4 },
  ];
}

function getEffectiveBookingStatus(booking: Pick<BookingItem, "status" | "latest_offer">) {
  if (booking.status === "disputed" && booking.latest_offer) {
    return "countered";
  }
  return booking.status;
}

function formatMoney(currencyCode: string, amount?: string | null) {
  if (!amount) return `${currencyCode} -`;
  return `${currencyCode} ${Number(amount).toLocaleString()}`;
}

function formatPhone(phone: string) {
  const normalized = phone.replace(/[^\d+]/g, "");
  if (normalized.startsWith("233") && !normalized.startsWith("+")) return `+${normalized}`;
  if (normalized.startsWith("0") && normalized.length === 10) return `+233 ${normalized.slice(1)}`;
  return phone;
}

function toNumber(value?: string | null) {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundCurrency(value: number) {
  return Math.round(value * 100) / 100;
}

function clampRatio(value: number) {
  if (!Number.isFinite(value)) return 0.4;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function formatDecimalInput(value: number) {
  return value.toFixed(2);
}

function formatPercent(value: number) {
  return `${Math.round(clampRatio(value) * 100)}%`;
}

function getBookingCardStatusLabel(status: string) {
  switch (status) {
    case "pending":
      return "Booking request";
    case "countered":
      return "Counteroffer";
    case "awaiting_deposit":
      return "Awaiting deposit";
    case "confirmed":
      return "Confirmed";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Cancelled";
    case "disputed":
      return "In review";
    default:
      return getBookingDisplayStatusLabel(status);
  }
}

function getBookingCardEyebrow(status: string) {
  switch (status) {
    case "pending":
      return "New request";
    case "countered":
      return "Needs response";
    case "awaiting_deposit":
      return "Deposit stage";
    case "confirmed":
      return "Confirmed booking";
    case "completed":
      return "Completed";
    case "cancelled":
      return "Closed";
    case "disputed":
      return "Support case";
    default:
      return "Booking";
  }
}

function formatStatusLabel(status: string) {
  return status.replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

function formatFundsState(status: string) {
  switch (status) {
    case "deposit_held":
      return "Deposit held safely";
    case "fully_held":
      return "Full amount held safely";
    case "payout_ready":
      return "Payout ready";
    case "payout_pending":
      return "Payout pending";
    case "payout_failed":
      return "Payout needs attention";
    case "payout_paid":
      return "Payout paid";
    case "refund_pending":
      return "Refund pending";
    case "compensation_pending":
      return "Compensation pending";
    case "disputed":
      return "Funds frozen for review";
    default:
      return "Awaiting payment";
  }
}

function getBookingDisplayStatusLabel(status: string) {
  switch (status) {
    case "disputed":
      return "In review";
    default:
      return formatStatusLabel(status);
  }
}

function getTalentBookingStatusCopy(status: string) {
  switch (status) {
    case "pending":
      return "A client has created a booking offer for you. Review the terms and either accept, counter, or reject it.";
    case "countered":
      return "This booking is in negotiation. Review the latest terms and decide whether to accept or continue negotiating.";
    case "awaiting_deposit":
      return "You have accepted the booking terms. The booking will move to confirmed once the client pays the deposit.";
    case "confirmed":
      return "The booking is confirmed and ready for delivery planning.";
    case "completed":
      return "This engagement has been completed.";
    case "cancelled":
      return "This booking is no longer active.";
    case "disputed":
      return "A support case is open on this booking and is under review while the booking details remain available.";
    default:
      return "Review the booking details and follow the next required action.";
  }
}

function formatTimestamp(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const styles = StyleSheet.create({
  section: {
    gap: theme.spacing[4],
  },
  sectionLead: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  list: {
    gap: theme.spacing[3],
  },
  emptyTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  detailScreen: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
    paddingHorizontal: 0,
    paddingTop: theme.spacing[4],
    gap: theme.spacing[4],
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
  modalScreen: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
    padding: theme.layout.screenPadding,
    gap: theme.spacing[4],
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: theme.spacing[4],
    borderBottomWidth: 1,
    borderBottomColor: theme.semanticColors.borderSoft,
  },
  modalTitleWrap: {
    flex: 1,
    gap: theme.spacing[1],
  },
  modalTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size["2xl"],
    color: theme.semanticColors.textPrimary,
  },
  modalSubtitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  modalForm: {
    gap: theme.spacing[3],
    paddingBottom: theme.spacing[8],
  },
  modalScroll: {
    flex: 1,
  },
  selectorRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  selectorChip: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  selectorChipActive: {
    backgroundColor: theme.semanticColors.primary,
    borderColor: theme.semanticColors.primary,
  },
  selectorChipLabel: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  selectorChipLabelActive: {
    color: theme.semanticColors.textOnDark,
  },
  helperText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  summaryCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surface,
    borderLeftWidth: 3,
    borderLeftColor: theme.semanticColors.primary,
    gap: theme.spacing[2],
  },
  summaryTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.xl,
    color: theme.semanticColors.textPrimary,
  },
  summaryMeta: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  summaryCounterpart: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  contactCard: {
    marginTop: theme.spacing[2],
    padding: theme.spacing[2],
    borderRadius: theme.radius.md,
    backgroundColor: theme.semanticColors.infoSoft,
  },
  contactCardTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textPrimary,
    marginBottom: 2,
  },
  timelineCard: {
    borderRadius: 0,
    paddingVertical: theme.spacing[4],
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[3],
  },
  sectionMiniTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  timelineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.stone[200],
  },
  timelineDotActive: {
    backgroundColor: theme.semanticColors.primary,
  },
  timelineLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textMuted,
  },
  timelineLabelActive: {
    color: theme.semanticColors.textPrimary,
  },
  paymentCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surfaceMuted,
    gap: theme.spacing[2],
    marginTop: theme.spacing[2],
  },
  payoutContractNote: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: theme.spacing[2],
    borderRadius: theme.radius.md,
    padding: theme.spacing[3],
    backgroundColor: theme.semanticColors.warningSoft,
    borderWidth: 1,
    borderColor: theme.colors.gold[300],
  },
  payoutContractText: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.colors.gold[600],
  },
  paymentActionsCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.infoSoft,
    borderWidth: 1,
    borderColor: theme.colors.teal[300],
    gap: theme.spacing[3],
  },
  paymentLine: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  fundsStatePill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.semanticColors.warningSoft,
    borderWidth: 1,
    borderColor: theme.colors.gold[300],
  },
  fundsStateText: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.colors.gold[600],
  },
  paymentHint: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
  },
  paymentNextStep: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textPrimary,
    marginTop: theme.spacing[2],
  },
  checkoutPendingCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[3],
    backgroundColor: theme.semanticColors.infoSoft,
    borderWidth: 1,
    borderColor: theme.colors.teal[300],
    gap: theme.spacing[2],
  },
  checkoutPendingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  checkoutPendingTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.colors.teal[600],
  },
  checkoutPendingAmount: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  checkoutPendingBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.xs,
    color: theme.semanticColors.textSecondary,
  },
  paymentFlowContent: {
    padding: theme.layout.screenPadding,
    gap: theme.spacing[4],
    paddingBottom: theme.spacing[8],
  },
  paymentFlowSummaryCard: {
    borderRadius: theme.radius.xl,
    padding: theme.spacing[5],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[2],
    ...theme.shadows.card,
  },
  paymentFlowEyebrow: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    letterSpacing: 0.8,
    color: theme.semanticColors.textMuted,
  },
  paymentFlowAmount: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.xl,
    color: theme.semanticColors.textPrimary,
  },
  paymentFlowTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  paymentFlowSection: {
    borderRadius: theme.radius.xl,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surfaceMuted,
    gap: theme.spacing[3],
  },
  paymentMethodRow: {
    flexDirection: "row",
    gap: theme.spacing[2],
  },
  paymentMethodChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[1],
    minHeight: 48,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[2],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    backgroundColor: theme.semanticColors.surface,
  },
  paymentMethodChipActive: {
    borderColor: theme.colors.teal[400],
    backgroundColor: theme.semanticColors.infoSoft,
  },
  paymentMethodChipLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
  },
  paymentMethodChipActiveLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.primary,
  },
  providerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  providerChip: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    backgroundColor: theme.semanticColors.surface,
  },
  providerChipActive: {
    borderColor: theme.colors.teal[400],
    backgroundColor: theme.semanticColors.infoSoft,
  },
  providerChipLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
  },
  providerChipLabelActive: {
    color: theme.semanticColors.primary,
  },
  paymentFlowStatusCard: {
    borderRadius: theme.radius.xl,
    padding: theme.spacing[5],
    backgroundColor: theme.semanticColors.warningSoft,
    borderWidth: 1,
    borderColor: theme.colors.gold[300],
    gap: theme.spacing[3],
  },
  paymentFlowStatusSuccess: {
    backgroundColor: theme.semanticColors.infoSoft,
    borderColor: theme.colors.teal[300],
  },
  paymentFlowStatusFailed: {
    backgroundColor: theme.semanticColors.dangerSoft,
    borderColor: theme.colors.ember[300],
  },
  paymentFlowStatusHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  paymentFlowStatusTitle: {
    flex: 1,
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  paymentFlowStatusBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  disputeList: {
    gap: theme.spacing[3],
  },
  disputeCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[3],
    backgroundColor: theme.semanticColors.dangerSoft,
    borderWidth: 1,
    borderColor: theme.colors.ember[300],
    gap: theme.spacing[2],
  },
  disputeTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  disputeBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  decisionSummaryCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.infoSoft,
    borderLeftWidth: 3,
    borderLeftColor: theme.semanticColors.primary,
    gap: theme.spacing[2],
  },
  decisionSummaryLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.primary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  decisionSummaryValue: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  decisionSummaryBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  paymentHistory: {
    gap: theme.spacing[1],
    marginTop: theme.spacing[2],
  },
  payoutHistory: {
    gap: theme.spacing[1],
    marginTop: theme.spacing[3],
    paddingTop: theme.spacing[3],
    borderTopWidth: 1,
    borderTopColor: theme.semanticColors.borderSoft,
  },
  paymentHistoryLine: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
  },
  actionStack: {
    gap: theme.spacing[3],
  },
  inlineActionRow: {
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  inlineActionItem: {
    flex: 1,
  },
  actionFormOverlay: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
  },
  actionFormSheet: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
    paddingHorizontal: 0,
    paddingTop: theme.spacing[6],
    paddingBottom: theme.spacing[8],
    gap: theme.spacing[4],
  },
  actionFormHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: theme.spacing[3],
    paddingBottom: theme.spacing[4],
    borderBottomWidth: 1,
    borderBottomColor: theme.semanticColors.borderSoft,
  },
  actionFormTitle: {
    flex: 1,
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size["2xl"],
    color: theme.semanticColors.textPrimary,
  },
  actionFormContent: {
    gap: theme.spacing[4],
    paddingBottom: theme.spacing[4],
  },
  offerDecisionCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surfaceMuted,
    gap: theme.spacing[3],
  },
  latestOfferCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[3],
    backgroundColor: theme.semanticColors.warningSoft,
    borderWidth: 1,
    borderColor: theme.colors.gold[400],
    gap: theme.spacing[1],
  },
  latestOfferLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.colors.gold[600],
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  latestOfferAmount: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.xl,
    color: theme.semanticColors.textPrimary,
  },
  latestOfferStatusValue: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.colors.gold[600],
    textTransform: "uppercase",
    letterSpacing: 0.3,
  },
  latestOfferBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.xs,
    color: theme.semanticColors.textPrimary,
  },
  latestOfferNote: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
  },
  historyLinkWrap: {
    marginTop: theme.spacing[2],
    alignSelf: "flex-start",
  },
  historyLinkButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    borderRadius: theme.radius.pill,
    backgroundColor: theme.semanticColors.surfaceMuted,
  },
  historyLink: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.primary,
  },
  offerHistorySection: {
    gap: theme.spacing[3],
    marginTop: theme.spacing[4],
  },
  offerHistoryCard: {
    borderRadius: theme.radius.xl,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  offerHistoryList: {
    gap: theme.spacing[4],
    paddingRight: theme.spacing[1],
  },
  offerHistoryScroll: {
    maxHeight: 220,
  },
  offerHistoryItem: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[2],
  },
  offerHistoryItemLatest: {
    borderColor: theme.colors.gold[400],
    backgroundColor: theme.semanticColors.warningSoft,
  },
  offerHistoryHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  offerHistoryParty: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  offerHistoryMeta: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
  },
  offerHistoryAmount: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  offerHistoryStatus: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.xs,
    color: theme.colors.gold[600],
  },
  offerHistoryNote: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  error: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.danger,
  },
  reviewCard: {
    gap: theme.spacing[3],
    padding: theme.spacing[4],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.accentSoft,
    borderWidth: 1,
    borderColor: theme.colors.gold[300],
  },
  myReviewSummary: {
    gap: theme.spacing[2],
  },
  starRow: {
    flexDirection: "row",
    gap: theme.spacing[1],
  },
  starPickerRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[2],
  },
  confirmOverlay: {
    flex: 1,
    backgroundColor: theme.semanticColors.overlay,
  },
  reviewKeyboard: {
    flex: 1,
  },
  confirmScrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    padding: theme.layout.screenPadding,
  },
  confirmCard: {
    gap: theme.spacing[3],
    padding: theme.spacing[5],
    borderRadius: theme.radius.xl,
    backgroundColor: theme.semanticColors.surface,
    ...theme.shadows.floating,
  },
  confirmTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.xl,
    color: theme.semanticColors.textPrimary,
  },
  confirmBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  confirmActions: {
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  confirmActionItem: {
    flex: 1,
  },
});
