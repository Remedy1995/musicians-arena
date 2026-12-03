import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { UserRole } from "../AppShell";
import { useMarketplaceData } from "../hooks/useMarketplaceData";
import { BookingItem, BookingPaymentSummary, DisputeItem, ReviewItem, UserSummary } from "../services/api/types";
import { api } from "../services/api";
import { ApiError } from "../services/api/client";
import { BookingCard } from "../components/BookingCard";
import { AppModal } from "../components/AppModal";
import { CompactStatusMenu } from "../components/CompactStatusMenu";
import { PageHeader } from "../components/PageHeader";
import { PrimaryButton } from "../components/PrimaryButton";
import { Screen } from "../components/Screen";
import { SectionHeader } from "../components/SectionHeader";
import { SecondaryButton } from "../components/SecondaryButton";
import { ModalCloseButton } from "../components/ModalCloseButton";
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
  marketplace: ReturnType<typeof useMarketplaceData>;
};

export function BookingsScreen({
  role,
  currentUser,
  token,
  marketplace,
  onNavigateTab,
  focusedBookingId,
  setFocusedBookingId,
  onWorkspacePress,
}: BookingsScreenProps) {
  const bookings = marketplace.bookings;
  type ClientTabOption = {
    key: "pending" | "active" | "countered" | "awaiting_deposit" | "confirmed" | "closed";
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
  const talentRequestBookings = useMemo(
    () => bookings.filter((booking) => ["pending", "countered"].includes(booking.status)),
    [bookings],
  );
  const talentActiveBookings = useMemo(
    () => bookings.filter((booking) => !["pending", "countered"].includes(booking.status)),
    [bookings],
  );
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [actionOpen, setActionOpen] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeType, setDisputeType] = useState<DisputeItem["dispute_type"]>("other");
  const [disputeDescription, setDisputeDescription] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [activeActionForm, setActiveActionForm] = useState<"accept" | "counteroffer" | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [paymentSummary, setPaymentSummary] = useState<BookingPaymentSummary | null>(null);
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
  const selectedBooking = useMemo(() => bookings.find((item) => item.id === selectedBookingId) ?? null, [bookings, selectedBookingId]);
  const latestOffer = selectedBooking?.latest_offer ?? null;
  const effectiveStatus = selectedBooking ? getEffectiveBookingStatus(selectedBooking) : null;
  const offerHistory = useMemo(
    () => [...(selectedBooking?.offer_history ?? [])].sort((left, right) => right.created_at.localeCompare(left.created_at)),
    [selectedBooking?.offer_history],
  );
  const latestOfferByCurrentUser = latestOffer?.proposed_by_id === currentUser.id;
  const acceptTerms = useMemo(() => buildAcceptTerms(selectedBooking, latestOffer), [selectedBooking, latestOffer]);
  const canRespondToInitialRequest = role === "talent" && effectiveStatus === "pending" && !latestOffer;
  const canRespondToCounteroffer = effectiveStatus === "countered" && !!latestOffer && !latestOfferByCurrentUser;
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
      setSelectedBookingId(focusedBookingId);
      setActionOpen(true);
      setFocusedBookingId(null);
    }
  }, [bookings, focusedBookingId, setFocusedBookingId]);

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
        {role === "client" ? (
          <CompactStatusMenu
            options={clientTabOptions}
            selectedKey={clientStatusTab}
            onChange={(key) => setClientStatusTab(key as ClientTabOption["key"])}
            countLabel={`${clientVisibleBookings.length} shown`}
          />
        ) : null}
        <View style={styles.list}>
          {(role === "talent" ? talentRequestBookings : clientVisibleBookings).map((item) => (
            <Pressable
              key={item.id}
              onPress={() => {
                setSelectedBookingId(item.id);
                setActionError(null);
                setActionOpen(true);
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
          {role === "talent" && talentRequestBookings.length === 0 ? <Text style={styles.helperText}>No new booking requests right now.</Text> : null}
          {role === "client" && clientVisibleBookings.length === 0 ? (
            <Text style={styles.helperText}>No bookings in this status right now.</Text>
          ) : null}
        </View>
      </View>}

      {role === "talent" && !(talentRequestBookings.length === 0 && talentActiveBookings.length === 0) ? (
        <View style={styles.section}>
          <SectionHeader title="Current bookings" action={`${talentActiveBookings.length} active`} />
          <View style={styles.list}>
            {talentActiveBookings.map((item) => (
              <Pressable
                key={item.id}
                onPress={() => {
                  setSelectedBookingId(item.id);
                  setActionError(null);
                  setActionOpen(true);
                }}
              >
                <BookingCard
                  title={item.title}
                  counterpart={item.city || "Client booking"}
                  date={item.start_time ? `${item.event_date} at ${item.start_time.slice(0, 5)}` : item.event_date}
                  amount={`${item.currency_code} ${Number(item.quoted_amount || item.budget_max || item.budget_min || 0).toLocaleString()}`}
                  status={getBookingCardStatusLabel(getEffectiveBookingStatus(item))}
                  eyebrow={getBookingCardEyebrow(getEffectiveBookingStatus(item))}
                />
              </Pressable>
            ))}
            {talentActiveBookings.length === 0 && talentRequestBookings.length > 0 ? (
              <Text style={styles.helperText}>Accepted bookings will appear here after a request is approved.</Text>
            ) : null}
          </View>
        </View>
      ) : null}

      </> : null}

      {actionOpen && activeActionForm === null && !historyOpen ? (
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
                {(() => {
                  const contact = role === "client" ? selectedBooking.talent : selectedBooking.client;
                  return contact.phone || contact.email ? (
                    <View style={styles.contactCard}>
                      <Text style={styles.contactCardTitle}>Contact details</Text>
                      {contact.phone ? <Text style={styles.summaryMeta}>Phone: {formatPhone(contact.phone)}</Text> : null}
                      {contact.email ? <Text style={styles.summaryMeta}>Email: {contact.email}</Text> : null}
                    </View>
                  ) : null;
                })()}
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
                <Text style={styles.paymentLine}>Deposit due: {formatMoney(selectedBooking.currency_code, paymentSummary?.deposit_amount || selectedBooking.deposit_amount)}</Text>
                <Text style={styles.paymentLine}>Deposit paid: {formatMoney(selectedBooking.currency_code, paymentSummary?.deposit_paid)}</Text>
                <Text style={styles.paymentLine}>Balance due: {formatMoney(selectedBooking.currency_code, paymentSummary?.balance_amount || selectedBooking.balance_amount)}</Text>
                <Text style={styles.paymentLine}>Balance paid: {formatMoney(selectedBooking.currency_code, paymentSummary?.balance_paid)}</Text>
                <Text style={styles.paymentLine}>Total paid: {formatMoney(selectedBooking.currency_code, paymentSummary?.total_paid)}</Text>
                <Text style={styles.paymentLine}>Verified in Paystack balance: {formatMoney(selectedBooking.currency_code, paymentSummary?.held_amount)}</Text>
                <Text style={styles.paymentLine}>Outstanding: {formatMoney(selectedBooking.currency_code, paymentSummary?.outstanding_amount)}</Text>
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
                    <Text style={styles.paymentLine}>Estimated platform fee: {formatMoney(selectedBooking.currency_code, paymentSummary?.projected_commission_amount)}</Text>
                    <Text style={styles.paymentLine}>Estimated talent payout: {formatMoney(selectedBooking.currency_code, paymentSummary?.projected_payout_amount)}</Text>
                    <Text style={styles.paymentLine}>Payout awaiting release: {formatMoney(selectedBooking.currency_code, paymentSummary?.payout_due_amount)}</Text>
                    <Text style={styles.paymentHint}>The estimate becomes payable after the event, organizer completion confirmation, and successful Paystack transfer.</Text>
                  </>
                ) : null}
                {loadingPaymentSummary ? <Text style={styles.paymentHint}>Refreshing payment summary...</Text> : null}
                {paymentSummary?.payments.length ? (
                  <View style={styles.paymentHistory}>
                    {paymentSummary.payments.slice(0, 3).map((payment) => (
                      <Text key={payment.id} style={styles.paymentHistoryLine}>
                        {payment.payment_type} • {formatMoney(payment.currency_code, payment.amount)} • {payment.fund_state}
                      </Text>
                    ))}
                  </View>
                ) : null}
                {paymentSummary?.refunds.length ? (
                  <View style={styles.payoutHistory}>
                    <Text style={styles.sectionMiniTitle}>Refund summary</Text>
                    {paymentSummary.refunds.slice(0, 3).map((refund) => (
                      <Text key={refund.id} style={styles.paymentHistoryLine}>
                        {refund.status} • {formatMoney(selectedBooking.currency_code, refund.amount)} • {refund.reason.replaceAll("_", " ")}
                      </Text>
                    ))}
                  </View>
                ) : null}
                {role === "talent" && paymentSummary?.payouts.length ? (
                  <View style={styles.payoutHistory}>
                    <Text style={styles.sectionMiniTitle}>Payout summary</Text>
                    {paymentSummary.payouts.slice(0, 3).map((payout) => (
                      <Text key={payout.id} style={styles.paymentHistoryLine}>
                        {payout.status} • Net {formatMoney(selectedBooking.currency_code, payout.net_amount)} • {payout.trigger_reason.replaceAll("_", " ")}
                      </Text>
                    ))}
                  </View>
                ) : null}
              </View>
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
              <View style={styles.actionStack}>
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
                    {effectiveStatus === "awaiting_deposit" ? (
                      <PrimaryButton
                        label={submitting ? "Opening checkout..." : "Pay deposit to secure booking"}
                        disabled={submitting}
                        onPress={() => {
                          void handlePaystackPayment("deposit");
                        }}
                      />
                    ) : null}
                    {paymentSummary?.can_pay_balance || (effectiveStatus === "confirmed" && Number(paymentSummary?.outstanding_amount ?? "0") > 0) ? (
                      <SecondaryButton
                        label="Pay balance"
                        onPress={() => {
                          void handlePaystackPayment("balance");
                        }}
                      />
                    ) : null}
                    {paystackCheckout ? (
                      <View style={styles.checkoutPendingCard}>
                        <View style={styles.checkoutPendingHeader}>
                          <MaterialCommunityIcons name="lock-check-outline" size={18} color={theme.colors.teal[600]} />
                          <Text style={styles.checkoutPendingTitle}>Checkout started</Text>
                        </View>
                        <Text style={styles.checkoutPendingBody}>
                          Complete the {paystackCheckout.paymentType} payment in Paystack, then return here to verify it.
                        </Text>
                        <SecondaryButton
                          label="Open Paystack again"
                          onPress={() => {
                            void Linking.openURL(paystackCheckout.authorizationUrl);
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
                    {paymentSummary?.can_confirm_completion ? (
                      <PrimaryButton
                        label="Confirm completion"
                        onPress={() => {
                          void handleBookingAction("complete");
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
              </View>
            </ScrollView>
          ) : null}
        </View>
      ) : null}
      <AppModal
        animationType="slide"
        visible={disputeOpen}
        onRequestClose={() => setDisputeOpen(false)}
      >
        <ModalSurface style={styles.modalScreen}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleWrap}>
              <Text style={styles.modalTitle}>Request booking review</Text>
              <Text style={styles.modalSubtitle}>Support will review the concern before any refund or compensation is released.</Text>
            </View>
            <ModalCloseButton onPress={() => setDisputeOpen(false)} accessibilityLabel="Close booking review" />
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
        </ModalSurface>
      </AppModal>
      <AppModal
        animationType="fade"
        transparent
        visible={activeActionForm !== null}
        onRequestClose={() => {
          setActiveActionForm(null);
          setActionOpen(true);
        }}
      >
        <ModalSurface style={styles.actionFormOverlay}>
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
              <ModalCloseButton
                onPress={() => {
                  setActiveActionForm(null);
                  setActionOpen(true);
                }}
                accessibilityLabel="Close booking form"
              />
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
                    <PrimaryButton
                      label={submitting ? "Working..." : "Submit acceptance"}
                      onPress={() => {
                        void handleBookingAction("accept");
                      }}
                    />
                    <SecondaryButton
                      label="Cancel"
                      onPress={() => {
                        setActiveActionForm(null);
                        setActionOpen(true);
                      }}
                    />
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
                    <PrimaryButton
                      label={submitting ? "Working..." : "Submit counteroffer"}
                      onPress={() => {
                        void handleCounteroffer();
                      }}
                    />
                    <SecondaryButton
                      label="Cancel"
                      onPress={() => {
                        setActiveActionForm(null);
                        setActionOpen(true);
                      }}
                    />
                  </View>
                </>
              ) : null}
            </ScrollView>
          </View>
        </ModalSurface>
      </AppModal>
      <AppModal
        animationType="slide"
        visible={historyOpen}
        onRequestClose={() => {
          setHistoryOpen(false);
          setActionOpen(true);
        }}
      >
        <ModalSurface style={styles.modalScreen}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Counteroffer history</Text>
            <ModalCloseButton
              onPress={() => {
                setHistoryOpen(false);
                setActionOpen(true);
              }}
              accessibilityLabel="Close counteroffer history"
            />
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
        </ModalSurface>
      </AppModal>
      <AppModal
        transparent
        animationType="fade"
        visible={reviewOpen}
        onRequestClose={() => setReviewOpen(false)}
      >
        <ModalSurface style={styles.confirmOverlay}>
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
        </ModalSurface>
      </AppModal>
    </Screen>
  );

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
      const updatedBooking = await api.bookingAction(token, selectedBooking.id, {
        action,
        no_show_party: noShowParty,
        quoted_amount: action === "accept" ? acceptTerms.quotedAmount : undefined,
        deposit_amount: action === "accept" ? acceptTerms.depositAmount : undefined,
        balance_amount: action === "accept" ? acceptTerms.balanceAmount : undefined,
      });
      await marketplace.refresh();
      if (role === "client" && updatedBooking.status === "awaiting_deposit") {
        // Keep the organizer on the payment step after the talent accepts.
        setSelectedBookingId(updatedBooking.id);
        setActionOpen(true);
        setPaymentSummary(await api.bookingPaymentSummary(token, updatedBooking.id));
      } else {
        closeModal();
      }
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to update booking.");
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

  async function handlePaystackPayment(paymentType: "deposit" | "balance" | "full") {
    if (!selectedBooking) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const checkout = await api.initializePaystackPayment(token, selectedBooking.id, paymentType);
      setPaystackCheckout({
        paymentType: checkout.payment_type,
        amount: checkout.amount,
        authorizationUrl: checkout.authorization_url,
        reference: checkout.provider_reference,
      });
      await Linking.openURL(checkout.authorization_url);
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to open Paystack checkout.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyPaystackPayment() {
    if (!selectedBooking || !paystackCheckout) return;
    setSubmitting(true);
    setActionError(null);
    try {
      await api.verifyPaystackPayment(token, selectedBooking.id, paystackCheckout.reference);
      const summary = await api.bookingPaymentSummary(token, selectedBooking.id);
      setPaymentSummary(summary);
      setPaystackCheckout(null);
      await marketplace.refresh();
    } catch (caught) {
      setActionError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to verify Paystack payment.");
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
    setPaymentSummary(null);
    setPaystackCheckout(null);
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
    padding: theme.layout.screenPadding,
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
  checkoutPendingBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.xs,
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
    gap: theme.spacing[3],
  },
  actionFormOverlay: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
  },
  actionFormSheet: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
    paddingHorizontal: theme.layout.screenPadding,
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
    justifyContent: "center",
    padding: theme.layout.screenPadding,
    backgroundColor: theme.semanticColors.overlay,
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
