export type UserRole = "account" | "client" | "talent";
export type Capability = "organizer" | "talent";

export type UserSummary = {
  id: string;
  username: string;
  email: string;
  phone: string;
  role: UserRole;
  status: string;
  capabilities: Capability[];
};

export type AuthResponse = {
  token: string;
  token_expires_at: string;
  user: UserSummary;
};

export type UserProfile = {
  id: string;
  display_name: string;
  first_name: string;
  last_name: string;
  profile_image_url: string | null;
  cover_image_url: string | null;
  bio: string;
  city: string;
  region: string;
  country: string;
  timezone: string;
};

export type ContactDetails = {
  email: string;
  phone: string;
};

export type MeResponse = {
  id: string;
  username: string;
  email: string;
  phone: string;
  role: UserRole;
  status: string;
  capabilities: Capability[];
  profiles: {
    talent: { exists: boolean };
    organizer: { exists: boolean };
  };
  profile: UserProfile;
  organizer_profile: OrganizerProfile | null;
};

export type OrganizerProfile = {
  id: string;
  organization_name: string;
  location: string;
  description: string;
  client_type: string;
  average_rating: string | number;
  review_count: number;
};

export type TalentSkillItem = {
  id: string;
  name: string;
  slug: string;
  skill_level?: string;
};

export type TalentEventTypeItem = {
  id: string;
  name: string;
  slug: string;
};

export type TalentMediaItem = {
  id: string;
  media_type: "image" | "audio" | "video";
  storage_url: string;
  file_url: string;
  thumbnail_url: string;
  mime_type: string;
  file_size_bytes: number | null;
  title: string;
  description: string;
  sort_order: number;
  visibility: "public" | "private";
  processing_status: "pending" | "ready" | "failed";
  created_at: string;
  updated_at: string;
};

export type TalentProfileMe = {
  stage_name: string;
  years_of_experience: number | null;
  primary_category: string | null;
  hourly_rate_min: string | null;
  hourly_rate_max: string | null;
  fixed_price_min: string | null;
  fixed_price_max: string | null;
  travel_radius_km?: number | null;
  profile: UserProfile;
  skills?: TalentSkillItem[];
  event_types?: TalentEventTypeItem[];
  media?: TalentMediaItem[];
};

export type TalentCategory = {
  id: string;
  name: string;
  slug: string;
};

export type EventType = {
  id: string;
  name: string;
  slug: string;
};

export type TalentListItem = {
  id: string;
  user_id: string;
  username: string;
  display_name: string;
  profile_image_url: string | null;
  city: string;
  region: string;
  bio: string;
  stage_name: string;
  years_of_experience: number | null;
  primary_category: TalentCategory | null;
  hourly_rate_min: string | null;
  hourly_rate_max: string | null;
  fixed_price_min: string | null;
  fixed_price_max: string | null;
  average_rating: string | number;
  review_count: number;
  booking_count: number;
  is_featured: boolean;
};

export type TalentDetailItem = TalentListItem & {
  travel_radius_km: number;
  response_time_minutes: number;
  reliability_score: string | number;
  verified_at: string | null;
  profile: UserProfile;
  contact: ContactDetails | null;
  skills: TalentSkillItem[];
  event_types: TalentEventTypeItem[];
  media: TalentMediaItem[];
};

export type GigCategory = {
  id: string;
  name: string;
  slug: string;
};

export type GigListItem = {
  id: string;
  organizer_id: string;
  organizer_name: string;
  event_type: string | null;
  event_type_name: string | null;
  title: string;
  description: string;
  status: string;
  visibility: string;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
  city: string;
  region: string;
  budget_min: string | null;
  budget_max: string | null;
  currency_code: string;
  is_urgent: boolean;
  required_categories: GigCategory[];
  interests_count: number;
  my_interest_status: string | null;
  my_interest_id: string | null;
  is_available: boolean;
  availability_label: string;
  created_at: string;
};

export type PageResponse<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

export type GigInterestItem = {
  id: string;
  talent_id: string;
  talent_username: string;
  display_name: string;
  profile_image_url: string | null;
  note: string;
  proposed_amount: string | null;
  initiated_by: "talent" | "organizer";
  status: string;
  has_active_booking: boolean;
  created_at: string;
  updated_at: string;
};

export type GigDetailItem = GigListItem & {
  venue_name: string;
  venue_address: string;
  organizer_contact: ContactDetails | null;
  interests: GigInterestItem[];
};

export type BookingTalent = {
  id: string;
  username: string;
  email: string;
  phone: string;
};

export type BookingClient = {
  id: string;
  username: string;
  email: string;
  phone: string;
};

export type BookingOfferItem = {
  id: string;
  proposed_by_id: string;
  amount: string;
  notes: string;
  status: "pending" | "accepted" | "rejected" | "expired";
  responded_at: string | null;
  created_at: string;
};

export type BookingItem = {
  id: string;
  client_id: string;
  gig: string | null;
  client: BookingClient;
  talent: BookingTalent;
  event_type: string | null;
  status: string;
  title: string;
  description: string;
  event_date: string;
  start_time: string | null;
  end_time: string | null;
  venue_name: string;
  venue_address: string;
  city: string;
  region: string;
  budget_min: string | null;
  budget_max: string | null;
  quoted_amount: string | null;
  deposit_amount: string | null;
  balance_amount: string | null;
  currency_code: string;
  latest_offer: BookingOfferItem | null;
  offer_history: BookingOfferItem[];
  created_at: string;
  updated_at: string;
};

export type DisputeItem = {
  id: string;
  booking: string;
  raised_by_id: string;
  dispute_type: "no_show" | "payment" | "quality" | "misconduct" | "other";
  status: "open" | "under_review" | "resolved" | "rejected";
  description: string;
  resolution_notes: string;
  resolved_by_id: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PaymentItem = {
  id: string;
  booking: string;
  payer: string;
  payment_type: string;
  amount: string;
  currency_code: string;
  provider_reference: string;
  status: string;
  fund_state: string;
  provider_fee_amount: string;
  metadata_json: Record<string, unknown>;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PayoutItem = {
  id: string;
  booking: string;
  payee: string;
  gross_amount: string;
  commission_amount: string;
  net_amount: string;
  status: string;
  payout_method: string;
  trigger_reason: string;
  idempotency_key: string;
  provider_reference: string;
  metadata_json: Record<string, unknown>;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PayoutRecipient = {
  id: string;
  recipient_type: "mobile_money" | "ghipss";
  display_name: string;
  masked_account: string;
  provider_id: string;
  provider_name: string;
  currency_code: string;
  status: "active" | "inactive";
  created_at: string;
  updated_at: string;
};

export type PayoutProviderOption = {
  id: string;
  name: string;
};

export type RefundItem = {
  id: string;
  booking: string;
  recipient: string;
  amount: string;
  currency_code: string;
  reason: string;
  status: string;
  provider_reference: string;
  metadata_json: Record<string, unknown>;
  processed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type BookingPaymentSummary = {
  booking_id: string;
  booking_status: string;
  quoted_amount: string | null;
  deposit_amount: string | null;
  balance_amount: string | null;
  currency_code: string;
  deposit_paid: string;
  balance_paid: string;
  total_paid: string;
  held_amount: string;
  outstanding_amount: string;
  refund_due_amount: string;
  talent_compensation_amount: string;
  commission_amount: string;
  platform_commission_rate: string;
  projected_commission_amount: string;
  projected_payout_amount: string;
  payout_due_amount: string;
  payout_released_amount: string;
  funds_state: string;
  next_step: string;
  settlement_requires_manual_allocation: boolean;
  balance_due_at: string | null;
  completion_confirmation_due_at: string | null;
  can_pay_deposit: boolean;
  can_pay_balance: boolean;
  can_confirm_completion: boolean;
  can_report_no_show: boolean;
  payments: PaymentItem[];
  payouts: PayoutItem[];
  refunds: RefundItem[];
};

export type PaystackCheckout = {
  payment_id: string;
  payment_type: "deposit" | "balance" | "full";
  amount: string;
  currency_code: string;
  provider_reference: string;
  authorization_url: string;
  access_code: string;
};

export type PaystackMobileMoneyPayment = {
  payment_id: string;
  payment_type: "deposit" | "balance" | "full";
  amount: string;
  currency_code: string;
  provider_reference: string;
  provider: "mtn" | "atl" | "vod";
  status: string;
  display_text: string;
};

export type ConversationParticipant = {
  id: string;
  user_id: string;
  username: string;
  display_name: string;
  profile_image_url: string | null;
  joined_at: string;
};

export type MessageItem = {
  id: string;
  conversation: string;
  sender_id: string;
  sender_username: string;
  message_type: string;
  body: string;
  media_url: string | null;
  delivered_at: string | null;
  read_at: string | null;
  created_at: string;
};

export type ConversationItem = {
  id: string;
  booking: string | null;
  gig: string | null;
  initiated_by: string;
  conversation_type: string;
  last_message_at: string | null;
  created_at: string;
  participants: ConversationParticipant[];
  last_message: MessageItem | null;
};

export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  body: string;
  payload_json: Record<string, unknown>;
  read_at: string | null;
  created_at: string;
  updated_at: string;
};

export type NotificationUnreadCount = {
  unread_count: number;
};

export type ReviewItem = {
  id: string;
  booking: string;
  reviewer_id: string;
  reviewer_username: string;
  reviewee_id: string;
  rating: number;
  comment: string;
  created_at: string;
};

export type WalletTransaction = {
  id: string;
  kind: "payment" | "payout" | "refund";
  direction: "in" | "out";
  label: string;
  amount: string;
  currency_code: string;
  status: string;
  created_at: string;
};

export type WalletSummary = {
  currency_code: string;
  balance_available: string;
  balance_pending: string;
  funds_received: string;
  funds_disbursed: string;
  funds_held: string;
  refunds_received: string;
  transactions: WalletTransaction[];
  settlement_note: string;
};

export type PushDevice = {
  id: string;
  expo_push_token: string;
  platform: "ios" | "android";
  device_name: string;
  is_active: boolean;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
};
