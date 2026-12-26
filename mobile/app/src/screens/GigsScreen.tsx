import { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

import { UserRole } from "../AppShell";
import { DateTimeField } from "../components/DateTimeField";
import { AppModal } from "../components/AppModal";
import { useMarketplaceData } from "../hooks/useMarketplaceData";
import { BookingItem, GigDetailItem, GigInterestItem, GigListItem, TalentDetailItem, TalentListItem, UserSummary } from "../services/api/types";
import { api } from "../services/api";
import { ApiError } from "../services/api/client";
import { GigCard } from "../components/GigCard";
import { FilterDropdown } from "../components/FilterDropdown";
import { PageHeader } from "../components/PageHeader";
import { PrimaryButton } from "../components/PrimaryButton";
import { ProfileAvatar } from "../components/ProfileAvatar";
import { Screen } from "../components/Screen";
import { SectionHeader } from "../components/SectionHeader";
import { SecondaryButton } from "../components/SecondaryButton";
import { TextField } from "../components/TextField";
import { ModalSurface } from "../components/ModalSurface";
import { theme } from "../theme/theme";

type GigsScreenProps = {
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
  focusedGigId: string | null;
  setFocusedGigId: (gigId: string | null) => void;
  onWorkspacePress?: () => void;
  onStackedDetailChange?: (open: boolean) => void;
  marketplace: ReturnType<typeof useMarketplaceData>;
};

export function GigsScreen({ role, marketplace, token, onNavigateTab, focusedGigId, setFocusedGigId, onWorkspacePress, onStackedDetailChange, setFocusedConversationId, setFocusedBookingId }: GigsScreenProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [editingGigId, setEditingGigId] = useState<string | null>(null);
  const [deleteGigTarget, setDeleteGigTarget] = useState<GigListItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [interestOpen, setInterestOpen] = useState(false);
  const [organizerGigOpen, setOrganizerGigOpen] = useState(false);
  const [selectedGigId, setSelectedGigId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [interestError, setInterestError] = useState<string | null>(null);
  const [gigDetail, setGigDetail] = useState<GigDetailItem | null>(null);
  const [gigDetailError, setGigDetailError] = useState<string | null>(null);
  const [selectedInterest, setSelectedInterest] = useState<GigInterestItem | null>(null);
  const [activeApplicantTab, setActiveApplicantTab] = useState<"interested" | "shortlisted" | "invited" | "accepted" | "declined">("interested");
  const [invitationResponding, setInvitationResponding] = useState(false);
  const [profileTarget, setProfileTarget] = useState<GigInterestItem | null>(null);
  const [viewedTalentDetail, setViewedTalentDetail] = useState<TalentDetailItem | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{
    interest: GigInterestItem;
    status: "shortlisted" | "invited" | "declined";
  } | null>(null);
  const [handoffMessage, setHandoffMessage] = useState<string | null>(null);
  const [convertForm, setConvertForm] = useState({
    quotedAmount: "",
    depositAmount: "",
    balanceAmount: "",
    notes: "",
  });
  const [convertDepositCustomized, setConvertDepositCustomized] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    eventDate: "",
    startTime: "",
    endTime: "",
    city: "",
    region: "",
    customRegion: "",
    venueName: "",
    venueAddress: "",
    budgetMin: "",
    budgetMax: "",
  });
  const [interestForm, setInterestForm] = useState({
    note: "",
    proposedAmount: "",
  });

  const defaultEventType = marketplace.eventTypes[0]?.id ?? null;
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const selectedGig = useMemo(
    () =>
      [...marketplace.gigs, ...marketplace.myGigs].find((item) => item.id === selectedGigId) ??
      (gigDetail?.id === selectedGigId ? gigDetail : null),
    [gigDetail, marketplace.gigs, marketplace.myGigs, selectedGigId],
  );
  const talentResponseLocked = role === "talent" && Boolean(selectedGig?.my_interest_status || selectedGig?.is_available === false);
  const renderedGigs = useMemo(() => {
    const scoped = role === "client" ? marketplace.myGigs : marketplace.gigs;
    const unique = new Map(scoped.map((gig) => [gig.id, gig]));
    return Array.from(unique.values());
  }, [marketplace.gigs, marketplace.myGigs, role]);
  const organizerGigCount = marketplace.myGigsCount;
  const viewedTalentProfile = useMemo<TalentListItem | null>(() => {
    if (!profileTarget) return null;
    return marketplace.talents.find((talent) => talent.user_id === profileTarget.talent_id) ?? null;
  }, [marketplace.talents, profileTarget]);

  useEffect(() => {
    if (!profileTarget) {
      setViewedTalentDetail(null);
      return;
    }
    void api.talentDetail(profileTarget.talent_id, token).then(setViewedTalentDetail).catch(() => setViewedTalentDetail(null));
  }, [profileTarget, token]);

  useEffect(() => {
    onStackedDetailChange?.(composerOpen || interestOpen || organizerGigOpen || Boolean(selectedInterest) || Boolean(profileTarget));
    return () => onStackedDetailChange?.(false);
  }, [composerOpen, interestOpen, onStackedDetailChange, organizerGigOpen, profileTarget, selectedInterest]);

  useEffect(() => {
    if (!focusedGigId) return;
    const gig = [...marketplace.gigs, ...marketplace.myGigs].find((item) => item.id === focusedGigId);
    setSelectedGigId(focusedGigId);
    if (role === "client") {
      const activeBooking = gig ? findBookingForGig(gig.id, gig, marketplace.bookings) : null;
      if (activeBooking) {
        setFocusedBookingId(activeBooking.id);
        onNavigateTab("bookings");
        setFocusedGigId(null);
        return;
      }
      void openOrganizerGig(focusedGigId);
    } else {
      setGigDetail(null);
      setInterestError(null);
      setInterestForm({
        note: gig?.my_interest_status ? "Your interest has already been submitted for this gig." : "",
        proposedAmount: "",
      });
      setInterestOpen(true);
      void api.gigDetail(token, focusedGigId).then(setGigDetail).catch(() => setGigDetail(null));
    }
    setFocusedGigId(null);
  }, [focusedGigId, marketplace.bookings, marketplace.gigs, marketplace.myGigs, onNavigateTab, role, setFocusedBookingId, setFocusedGigId, token]);

  function getInterestStatusLabel(status: string | null | undefined) {
    switch (status) {
      case "interested":
        return "Request sent";
      case "shortlisted":
        return "Shortlisted";
      case "invited":
        return "Invitation pending";
      case "invite_accepted":
        return "Invitation accepted";
      case "declined":
        return "Not selected";
      default:
        return null;
    }
  }

  function getDecisionCopy(status: "shortlisted" | "invited" | "declined") {
    switch (status) {
      case "shortlisted":
        return {
          title: "Shortlist this talent?",
          body: "This keeps the talent in your preferred pool and marks them as a strong fit for the gig.",
        };
      case "invited":
        return {
          title: "Invite this talent?",
          body: "This sends an invitation. The talent must accept it before you can create a booking offer.",
        };
      case "declined":
        return {
          title: "Decline this talent?",
          body: "This removes the talent from the active applicant flow for this gig.",
        };
      default:
        return {
          title: "Confirm action",
          body: "Please confirm this action.",
        };
    }
  }

  async function respondToInvitation(status: "invite_accepted" | "declined") {
    if (!selectedGig?.my_interest_id) return;
    setInvitationResponding(true);
    setInterestError(null);
    try {
      await api.respondToGigInvitation(token, selectedGig.my_interest_id, status);
      await marketplace.refresh();
    } catch (caught) {
      const message = caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to update this invitation.";
      const normalizedMessage = message.toLowerCase();
      if (normalizedMessage.includes("already been accepted") || normalizedMessage.includes("no longer available") || normalizedMessage.includes("no longer available for a response")) {
        await marketplace.refresh();
        if (selectedGigId) {
          try {
            setGigDetail(await api.gigDetail(token, selectedGigId));
          } catch {
            // The refreshed gig list remains the source of truth if the detail request races the update.
          }
        }
        setInterestError(null);
      } else {
        setInterestError(message);
      }
    } finally {
      setInvitationResponding(false);
    }
  }

  const groupedInterests = useMemo(() => {
    const groups: Record<"interested" | "shortlisted" | "invited" | "accepted" | "declined", GigInterestItem[]> = {
      interested: [],
      shortlisted: [],
      invited: [],
      accepted: [],
      declined: [],
    };
    (gigDetail?.interests || []).forEach((interest) => {
      if (interest.status === "shortlisted") {
        groups.shortlisted.push(interest);
      } else if (interest.status === "invited") {
        groups.invited.push(interest);
      } else if (interest.status === "invite_accepted") {
        groups.accepted.push(interest);
      } else if (interest.status === "declined") {
        groups.declined.push(interest);
      } else {
        groups.interested.push(interest);
      }
    });
    return groups;
  }, [gigDetail]);
  const activeTabInterests = groupedInterests[activeApplicantTab];
  const hasAcceptedInvitation = Boolean(gigDetail?.interests.some((interest) => interest.status === "invite_accepted"));
  const gigInvitationLocked = gigDetail?.is_available === false;

  return (
    <Screen>
      {!interestOpen && !organizerGigOpen && !composerOpen ? <>
      <PageHeader
        title={role === "client" ? "My gigs" : "Available gigs"}
        body={
          role === "client"
            ? "Create opportunities, review talent, and manage bookings."
            : "See nearby opportunities that match your skill set and show interest quickly."
        }
        workspaceLabel={role === "client" ? "Organizer" : "Talent"}
        onWorkspacePress={onWorkspacePress}
      />

      <View style={styles.heroActions}>
        {role === "client" ? (
          <PrimaryButton
            label="Create a gig opportunity"
            onPress={() => {
              setComposerOpen(true);
            }}
          />
        ) : (
          <PrimaryButton
            label="Open messages"
            onPress={() => {
              onNavigateTab("messages");
            }}
          />
        )}
      </View>
      {handoffMessage ? (
        <Pressable
          onPress={() => {
            onNavigateTab(handoffMessage.includes("booking") ? "bookings" : "messages");
          }}
          style={styles.handoffCard}
        >
          <Text style={styles.handoffTitle}>Workflow ready</Text>
          <Text style={styles.handoffBody}>{handoffMessage}</Text>
          <Text style={styles.handoffLink}>{handoffMessage.includes("booking") ? "Open bookings" : "Open messages"}</Text>
        </Pressable>
      ) : null}

      <View style={styles.section}>
        <SectionHeader
          title={role === "client" ? "Posted opportunities" : "Recommended gigs"}
          action={role === "client" ? `${organizerGigCount} posted` : undefined}
        />
        <View style={styles.list}>
          {renderedGigs.map((gig) => (
            <View key={gig.id} style={styles.gigListItem}>
              <GigCard
                onPress={() => {
                  if (role === "talent") {
                    setSelectedGigId(gig.id);
                    setGigDetail(null);
                    void api.gigDetail(token, gig.id).then(setGigDetail).catch(() => setGigDetail(null));
                    setInterestError(null);
                    setInterestForm({
                      note: gig.my_interest_status ? "Your interest has already been submitted for this gig." : "",
                      proposedAmount: "",
                    });
                    setInterestOpen(true);
                  } else {
                    const activeBooking = findBookingForGig(gig.id, gig, marketplace.bookings);
                    if (activeBooking) {
                      setFocusedBookingId(activeBooking.id);
                      onNavigateTab("bookings");
                    } else {
                      void openOrganizerGig(gig.id);
                    }
                  }
                }}
                title={gig.title}
                venue={[gig.city, gig.region].filter(Boolean).join(", ")}
                  timing={gig.start_time ? `${gig.event_date} at ${gig.start_time.slice(0, 5)}` : gig.event_date}
                  budget={gig.budget_min && gig.budget_max ? `${gig.currency_code} ${Number(gig.budget_min).toLocaleString()} - ${Number(gig.budget_max).toLocaleString()}` : "Budget open"}
                  urgency={gig.is_urgent ? "Urgent" : gig.availability_label}
                  roles={gig.required_categories.map((item) => item.name)}
                  applicantCount={role === "client" ? gig.interests_count : 0}
                  interestStatusLabel={role === "talent" ? getInterestStatusLabel(gig.my_interest_status) : null}
                  metaLabel={
                    role === "client"
                      ? `${gig.interests_count} ${gig.interests_count === 1 ? "talent has" : "talents have"} shown interest. Tap to review.`
                      : gig.is_available === false
                        ? gig.availability_label
                        : gig.my_interest_status
                        ? "This gig already has your response on record."
                        : "Tap to review details and show interest."
                  }
                  footer={role === "client" ? (
                    <View style={styles.gigActions}>
                      <Pressable onPress={() => void openEditGig(gig)} style={styles.gigActionButton} accessibilityRole="button">
                        <MaterialCommunityIcons name="pencil-outline" size={16} color={theme.semanticColors.primary} />
                        <Text style={styles.gigActionLabel}>Edit</Text>
                      </Pressable>
                      <Pressable onPress={() => void openDeleteGig(gig.id)} style={[styles.gigActionButton, styles.gigDeleteButton]} accessibilityRole="button">
                        <MaterialCommunityIcons name="trash-can-outline" size={16} color={theme.colors.ember[600]} />
                        <Text style={[styles.gigActionLabel, styles.gigDeleteLabel]}>Delete</Text>
                      </Pressable>
                    </View>
                  ) : undefined}
              />
            </View>
          ))}
          {!marketplace.loading && role === "client" && renderedGigs.length === 0 ? (
            <Text style={styles.helperSubtext}>Your gigs will appear here after you publish them.</Text>
          ) : null}
          {!marketplace.loading && role === "talent" && renderedGigs.length === 0 ? (
            <Text style={styles.helperSubtext}>
              Open gigs will appear here once organizers publish them. Some bookings may still require talent categories on your profile before you can submit interest.
            </Text>
          ) : null}
          {role === "talent" && marketplace.gigsNextPage ? (
            <SecondaryButton
              label={marketplace.loadingMoreGigs ? "Loading opportunities..." : "Load more opportunities"}
              disabled={marketplace.loadingMoreGigs}
              onPress={() => {
                void marketplace.loadMoreGigs();
              }}
            />
          ) : null}
          {role === "client" && marketplace.myGigsNextPage ? (
            <SecondaryButton
              label={marketplace.loadingMoreMyGigs ? "Loading opportunities..." : "Load more opportunities"}
              disabled={marketplace.loadingMoreMyGigs}
              onPress={() => void marketplace.loadMoreMyGigs()}
            />
          ) : null}
          {marketplace.error ? <Text style={styles.error}>{marketplace.error}</Text> : null}
        </View>
      </View>
      </> : null}

      {composerOpen ? (
        <View style={styles.detailScreen}>
          <KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleGroup}>
              <View style={styles.modalAccentBar} />
              <Text style={styles.modalTitle}>{editingGigId ? "Edit gig" : "Create a gig"}</Text>
            </View>
            <Pressable onPress={() => setComposerOpen(false)} style={styles.detailBackButton} accessibilityRole="button" accessibilityLabel="Back to gigs">
              <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.modalForm}
            keyboardShouldPersistTaps="handled"
          >
            <TextField label="Title" value={form.title} onChangeText={(value) => setForm((current) => ({ ...current, title: value }))} />
            <TextField label="Description" value={form.description} onChangeText={(value) => setForm((current) => ({ ...current, description: value }))} multiline />
            <View style={styles.fieldGroupCard}>
              <Text style={styles.fieldGroupLabel}>Event timing</Text>
              <DateTimeField
                label="Event date"
                mode="date"
                value={form.eventDate}
                onChange={(value) => setForm((current) => ({ ...current, eventDate: value }))}
                helperText="Pick the date for the program or event."
              />
              <View style={styles.timeRow}>
                <DateTimeField label="Start time" mode="time" value={form.startTime} onChange={(value) => setForm((current) => ({ ...current, startTime: value }))} helperText="Required" />
                <DateTimeField label="End time" mode="time" value={form.endTime} onChange={(value) => setForm((current) => ({ ...current, endTime: value }))} helperText="Optional" />
              </View>
            </View>
            <View style={styles.fieldGroupCard}>
              <Text style={styles.fieldGroupLabel}>Venue details</Text>
              <TextField label="City / Town" value={form.city} onChangeText={(value) => setForm((current) => ({ ...current, city: value }))} />
              <TextField label="Region / State / Province" value={form.region} onChangeText={(value) => setForm((current) => ({ ...current, region: value }))} placeholder="Type a region, state, or province" />
              <TextField label="Venue name" value={form.venueName} onChangeText={(value) => setForm((current) => ({ ...current, venueName: value }))} />
              <TextField
                label="Venue address"
                value={form.venueAddress}
                onChangeText={(value) => setForm((current) => ({ ...current, venueAddress: value }))}
                placeholder="Enter the full venue address"
                multiline
              />
            </View>
            <View style={styles.fieldGroupCard}>
              <Text style={styles.fieldGroupLabel}>Budget range (GHS)</Text>
              <View style={styles.budgetRow}>
                <View style={styles.budgetField}>
                  <TextField label="Min" value={form.budgetMin} onChangeText={(value) => setForm((current) => ({ ...current, budgetMin: value }))} keyboardType="phone-pad" />
                </View>
                <View style={styles.budgetField}>
                  <TextField label="Max" value={form.budgetMax} onChangeText={(value) => setForm((current) => ({ ...current, budgetMax: value }))} keyboardType="phone-pad" />
                </View>
              </View>
            </View>
            <View style={styles.fieldGroupCard}>
              <Text style={styles.fieldGroupLabel}>Eligible talent categories</Text>
              <Text style={styles.helperSubtext}>
                Choose the kinds of talents that should be allowed to show interest in this gig.
              </Text>
              <View style={styles.categoryChips}>
                {marketplace.categories.map((category) => {
                  const selected = selectedCategoryIds.includes(category.id);
                  return (
                    <Pressable
                      key={category.id}
                      onPress={() => {
                        setSelectedCategoryIds((current) =>
                          current.includes(category.id)
                            ? current.filter((item) => item !== category.id)
                            : [...current, category.id],
                        );
                      }}
                      style={[styles.categoryChip, selected ? styles.categoryChipActive : undefined]}
                    >
                      <Text style={[styles.categoryChipLabel, selected ? styles.categoryChipLabelActive : undefined]}>
                        {category.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            {submitError ? <Text style={styles.error}>{submitError}</Text> : null}
            <PrimaryButton
              label={submitting ? (editingGigId ? "Saving..." : "Creating...") : editingGigId ? "Save changes" : "Publish gig"}
              onPress={() => {
                void (async () => {
                  setSubmitting(true);
                  setSubmitError(null);
                  try {
                    const payload = {
                      event_type: defaultEventType,
                      title: form.title,
                      description: form.description,
                      visibility: "public",
                      event_date: form.eventDate,
                      start_time: form.startTime,
                      end_time: form.endTime || null,
                      venue_name: form.venueName,
                      venue_address: form.venueAddress,
                      city: form.city,
                      region: form.region,
                      budget_min: form.budgetMin || null,
                      budget_max: form.budgetMax || null,
                      currency_code: "GHS",
                      is_urgent: false,
                      required_category_ids: selectedCategoryIds,
                    };
                    if (editingGigId) {
                      await api.updateGig(token, editingGigId, payload);
                    } else {
                      await api.createGig(token, payload);
                    }
                    await marketplace.refresh();
                    setComposerOpen(false);
                    setEditingGigId(null);
                    setForm({
                      title: "",
                      description: "",
                      eventDate: "",
                      startTime: "",
                      endTime: "",
                      city: "",
                      region: "",
                      customRegion: "",
                      venueName: "",
                      venueAddress: "",
                      budgetMin: "",
                      budgetMax: "",
                    });
                    setSelectedCategoryIds([]);
                  } catch (caught) {
                    setSubmitError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to create gig.");
                  } finally {
                    setSubmitting(false);
                  }
                })();
              }}
            />
            <View style={styles.formBottomSpacer} />
          </ScrollView>
          </KeyboardAvoidingView>
        </View>
      ) : null}

      <AppModal
        transparent
        animationType="fade"
        visible={Boolean(deleteGigTarget)}
        onRequestClose={() => {
          setDeleteGigTarget(null);
          setDeleteError(null);
        }}
      >
        <ModalSurface style={styles.confirmOverlay}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>Delete this gig?</Text>
            <Text style={styles.confirmBody}>
              {deleteGigTarget ? `“${deleteGigTarget.title}” will no longer be available to talents.` : ""}
            </Text>
            {deleteError ? <Text style={styles.error}>{deleteError}</Text> : null}
            <View style={styles.confirmActions}>
              <View style={styles.confirmActionItem}>
                <SecondaryButton
                  label="Cancel"
                  onPress={() => {
                    setDeleteGigTarget(null);
                    setDeleteError(null);
                  }}
                />
              </View>
              <View style={styles.confirmActionItem}>
                <PrimaryButton
                  label={submitting ? "Deleting..." : "Delete"}
                  disabled={submitting}
                  onPress={() => {
                    if (!deleteGigTarget) return;
                    void (async () => {
                      setSubmitting(true);
                      try {
                        await api.deleteGig(token, deleteGigTarget.id);
                        setDeleteGigTarget(null);
                        await marketplace.refresh();
                      } catch (caught) {
                        setDeleteError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to delete this gig.");
                      } finally {
                        setSubmitting(false);
                      }
                    })();
                  }}
                />
              </View>
            </View>
          </View>
        </ModalSurface>
      </AppModal>

      {interestOpen ? (
        <View style={styles.detailScreen}>
          <KeyboardAvoidingView style={styles.modalKeyboard} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleGroup}>
              <View style={styles.modalAccentBar} />
              <Text style={styles.modalTitle}>{talentResponseLocked ? "Gig details" : "Show interest"}</Text>
            </View>
            <Pressable onPress={() => setInterestOpen(false)} style={styles.detailBackButton} accessibilityRole="button" accessibilityLabel="Back to gigs">
              <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.modalForm} keyboardShouldPersistTaps="handled">
            {selectedGig ? (
              talentResponseLocked ? (
                <View style={styles.talentGigDetailStack}>
                  <View style={styles.talentGigHeroCard}>
                    <View style={styles.talentGigHeroTop}>
                      <View style={styles.talentGigHeroText}>
                        <Text style={styles.gigContextTitle}>{selectedGig.title}</Text>
                        <Text style={styles.gigContextMeta}>Hosted by {selectedGig.organizer_name}</Text>
                        {gigDetail?.id === selectedGig.id && gigDetail.organizer_contact && (gigDetail.organizer_contact.phone || gigDetail.organizer_contact.email) ? (
                          <View style={styles.talentGigContactCard}>
                            <Text style={styles.talentGigSectionTitle}>Organizer contact</Text>
                            {gigDetail.organizer_contact.phone ? <Text style={styles.talentGigFactValue}>{formatPhone(gigDetail.organizer_contact.phone)}</Text> : null}
                            {gigDetail.organizer_contact.email ? <Text style={styles.talentGigFactValue}>{gigDetail.organizer_contact.email}</Text> : null}
                          </View>
                        ) : null}
                      </View>
                      <View style={[styles.talentGigUrgencyPill, selectedGig.is_urgent ? styles.talentGigUrgencyPillUrgent : undefined]}>
                        <Text style={[styles.talentGigUrgencyLabel, selectedGig.is_urgent ? styles.talentGigUrgencyLabelUrgent : undefined]}>
                          {selectedGig.is_urgent ? "Urgent" : selectedGig.availability_label}
                        </Text>
                      </View>
                    </View>
                    {selectedGig.description ? <Text style={styles.gigDetailBody}>{selectedGig.description}</Text> : null}
                  </View>

                  <View style={styles.talentGigFactsRow}>
                    <View style={styles.talentGigFactCard}>
                      <Text style={styles.talentGigFactLabel}>When</Text>
                      <Text style={styles.talentGigFactValue}>
                        {selectedGig.event_date}
                        {selectedGig.start_time ? ` • ${selectedGig.start_time.slice(0, 5)}` : ""}
                      </Text>
                    </View>
                    <View style={styles.talentGigFactCard}>
                      <Text style={styles.talentGigFactLabel}>Where</Text>
                      <Text style={styles.talentGigFactValue}>
                        {[selectedGig.city, selectedGig.region].filter(Boolean).join(", ") || "Location not specified"}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.talentGigFactCardFull}>
                    <Text style={styles.talentGigFactLabel}>Budget</Text>
                    <Text style={styles.talentGigBudgetValue}>
                      {selectedGig.budget_min && selectedGig.budget_max
                        ? `${selectedGig.currency_code} ${Number(selectedGig.budget_min).toLocaleString()} - ${Number(selectedGig.budget_max).toLocaleString()}`
                        : "Budget open"}
                    </Text>
                  </View>

                  {selectedGig.required_categories.length > 0 ? (
                    <View style={styles.talentGigSectionCard}>
                      <Text style={styles.talentGigSectionTitle}>Eligible categories</Text>
                      <View style={styles.talentGigCategoryRow}>
                        {selectedGig.required_categories.map((category) => (
                          <View key={category.id} style={styles.talentGigCategoryChip}>
                            <Text style={styles.talentGigCategoryLabel}>{category.name}</Text>
                          </View>
                        ))}
                      </View>
                    </View>
                  ) : null}

                  <View style={styles.talentStatusCard}>
                    <Text style={styles.talentStatusLabel}>Your current status</Text>
                    <Text style={styles.talentStatusValue}>
                      {selectedGig.my_interest_status
                        ? getInterestStatusLabel(selectedGig.my_interest_status) || selectedGig.my_interest_status
                        : selectedGig.availability_label}
                    </Text>
                    <Text style={styles.talentStatusBody}>
                      {selectedGig.is_available === false && !selectedGig.my_interest_status
                        ? "This opportunity has moved into a booking and is no longer accepting new interest. Check your bookings or messages for the next step."
                        : selectedGig.my_interest_status === "invited" && selectedGig.is_available === false
                          ? "This opportunity has moved into booking. Open your bookings or messages for the next step."
                        : selectedGig.my_interest_status === "invited"
                          ? "The organizer invited you to this opportunity. Accept it to continue toward booking, or decline if you are unavailable."
                        : selectedGig.my_interest_status === "invite_accepted"
                          ? "Invitation accepted. The organizer can now prepare the booking. Keep the conversation open for the next step."
                        : selectedGig.my_interest_status === "shortlisted"
                          ? "You are in the organizer's preferred pool for this gig."
                          : selectedGig.my_interest_status === "declined"
                            ? "The organizer has closed this application for the current gig."
                            : "Your interest has been submitted and is awaiting organizer review."}
                    </Text>
                    {selectedGig.my_interest_status === "invited" && selectedGig.is_available !== false ? (
                      <View style={styles.invitationResponseRow}>
                        <Pressable
                          disabled={invitationResponding}
                          style={[styles.invitationResponseButton, styles.invitationAcceptButton]}
                          onPress={() => void respondToInvitation("invite_accepted")}
                        >
                          <Text style={styles.invitationAcceptLabel}>{invitationResponding ? "Saving..." : "Accept invitation"}</Text>
                        </Pressable>
                        <Pressable
                          disabled={invitationResponding}
                          style={[styles.invitationResponseButton, styles.invitationDeclineButton]}
                          onPress={() => void respondToInvitation("declined")}
                        >
                          <Text style={styles.invitationDeclineLabel}>Decline</Text>
                        </Pressable>
                      </View>
                    ) : selectedGig.my_interest_status === "invite_accepted" ? (
                      <PrimaryButton
                        label="Open messages"
                        onPress={() => {
                          setInterestOpen(false);
                          onNavigateTab("messages");
                        }}
                      />
                    ) : null}
                  </View>
                </View>
              ) : (
                <View style={styles.gigContextCard}>
                  <Text style={styles.gigContextTitle}>{selectedGig.title}</Text>
                  <Text style={styles.gigContextMeta}>
                    {selectedGig.city}, {selectedGig.region} • {selectedGig.event_date}
                  </Text>
                  {selectedGig.description ? <Text style={styles.gigDetailBody}>{selectedGig.description}</Text> : null}
                  <Text style={styles.gigContextMeta}>Let the organizer know why you're the right fit.</Text>
                </View>
              )
            ) : null}
            {!talentResponseLocked ? (
              <>
                <TextField
                  label="Message to organizer"
                  value={interestForm.note}
                  onChangeText={(value) => setInterestForm((current) => ({ ...current, note: value }))}
                  multiline
                />
                <TextField
                  label="Proposed amount (GHS)"
                  value={interestForm.proposedAmount}
                  onChangeText={(value) => setInterestForm((current) => ({ ...current, proposedAmount: value }))}
                  keyboardType="phone-pad"
                />
              </>
            ) : null}
            {interestError ? <Text style={styles.error}>{interestError}</Text> : null}
            {!talentResponseLocked ? (
              <PrimaryButton
                label={submitting ? "Sending..." : "Submit interest"}
                onPress={() => {
                  if (!selectedGig) return;
                  void (async () => {
                    setSubmitting(true);
                    setInterestError(null);
                    try {
                      await api.showInterestInGig(token, selectedGig.id, {
                        note: interestForm.note || undefined,
                        proposed_amount: interestForm.proposedAmount || null,
                      });
                      await marketplace.refresh();
                      setInterestOpen(false);
                      setInterestForm({ note: "", proposedAmount: "" });
                    } catch (caught) {
                      setInterestError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to submit interest.");
                    } finally {
                      setSubmitting(false);
                    }
                  })();
                }}
              />
            ) : null}
            <View style={styles.formBottomSpacer} />
          </ScrollView>
          </KeyboardAvoidingView>
        </View>
      ) : null}

      {organizerGigOpen && !selectedInterest && !decisionTarget && !profileTarget ? (
        <View style={styles.detailScreen}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleGroup}>
              <View style={styles.modalAccentBar} />
              <Text style={styles.modalTitle}>Gig applicants</Text>
            </View>
            <Pressable onPress={() => setOrganizerGigOpen(false)} style={styles.detailBackButton} accessibilityRole="button" accessibilityLabel="Back to gigs">
              <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
            </Pressable>
          </View>
          {gigDetail ? (
            <ScrollView contentContainerStyle={styles.modalForm}>
              <Text style={styles.helperText}>{gigDetail.title}</Text>
              <Text style={styles.helperSubtext}>
                {gigDetail.city}, {gigDetail.region} • {gigDetail.event_date}
              </Text>
              <FilterDropdown
                options={[
                  { key: "interested", label: "Interested" },
                  { key: "shortlisted", label: "Shortlisted" },
                  { key: "invited", label: "Invited" },
                  { key: "accepted", label: "Accepted" },
                  { key: "declined", label: "Declined" },
                ]}
                selectedKey={activeApplicantTab}
                onChange={(key) => setActiveApplicantTab(key as typeof activeApplicantTab)}
                headerLabel="Browse applicants"
                menuTitle="All applicant statuses"
              />
              {gigDetail.interests.length === 0 ? <Text style={styles.helperSubtext}>No interests yet for this gig.</Text> : null}
              {gigDetail.interests.length > 0 ? (
                <View style={styles.statusSection}>
                  <Text style={styles.statusSectionTitle}>
                    {activeApplicantTab.charAt(0).toUpperCase() + activeApplicantTab.slice(1)}
                  </Text>
                  {activeTabInterests.length === 0 ? (
                    <Text style={styles.helperSubtext}>No applicants in this state yet.</Text>
                  ) : null}
                  {activeTabInterests.map((interest) => (
                    <View key={interest.id} style={styles.interestCard}>
                      <View style={styles.interestHeaderRow}>
                        <ProfileAvatar
                          label={interest.display_name || interest.talent_username}
                          imageUri={interest.profile_image_url}
                          size={52}
                          borderRadius={theme.radius.lg}
                        />
                        <View style={styles.interestHeaderText}>
                          <Text style={styles.interestName}>{interest.display_name || interest.talent_username}</Text>
                          <Text style={styles.interestMeta}>
                            {getInterestStatusLabel(interest.status) || interest.status} {interest.proposed_amount ? `• GHS ${Number(interest.proposed_amount).toLocaleString()}` : ""}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.interestNote}>{interest.note || "No note provided."}</Text>
                      {interest.status === "interested" || interest.status === "shortlisted" ? (
                        hasAcceptedInvitation || gigInvitationLocked ? (
                          <View style={styles.decisionLockedCard}>
                            <Text style={styles.decisionLockedTitle}>{hasAcceptedInvitation ? "Gig reserved" : "Gig unavailable"}</Text>
                            <Text style={styles.decisionLockedBody}>
                              {hasAcceptedInvitation
                                ? "Another talent accepted this invitation. This applicant cannot be invited to the gig."
                                : "This gig is already in a booking and cannot accept new invitations."}
                            </Text>
                          </View>
                        ) : (
                        <View style={styles.decisionRow}>
                          {interest.status === "interested" ? (
                            <Pressable
                              style={[styles.decisionButton, styles.decisionButtonShortlist]}
                              onPress={() => setDecisionTarget({ interest, status: "shortlisted" })}
                            >
                              <Text style={[styles.decisionButtonLabel, styles.decisionButtonLabelDark]}>Shortlist</Text>
                            </Pressable>
                          ) : (
                            <View style={[styles.decisionButton, styles.decisionButtonCurrentState]}>
                              <Text style={[styles.decisionButtonLabel, styles.decisionButtonLabelDark]}>Shortlisted</Text>
                            </View>
                          )}
                          <Pressable
                            style={[styles.decisionButton, styles.decisionButtonInvite]}
                            onPress={() => setDecisionTarget({ interest, status: "invited" })}
                          >
                            <Text style={[styles.decisionButtonLabel, styles.decisionButtonLabelDark]}>Invite</Text>
                          </Pressable>
                          <Pressable
                            style={[styles.decisionButton, styles.decisionButtonDecline]}
                            onPress={() => setDecisionTarget({ interest, status: "declined" })}
                          >
                            <Text style={[styles.decisionButtonLabel, styles.decisionButtonLabelDark]}>Decline</Text>
                          </Pressable>
                        </View>
                        )
                      ) : (
                        <View style={styles.decisionLockedCard}>
                          <Text style={styles.decisionLockedTitle}>
                          {interest.status === "shortlisted"
                              ? "Talent shortlisted"
                              : interest.status === "invited"
                                ? "Invitation sent"
                                : interest.status === "invite_accepted"
                                  ? "Invitation accepted"
                                : "Talent declined"}
                          </Text>
                          <Text style={styles.decisionLockedBody}>
                            {interest.status === "shortlisted"
                              ? "This applicant has already been shortlisted for this gig."
                              : interest.status === "invited"
                                ? "This applicant has already been invited to move forward."
                                : interest.status === "invite_accepted"
                                  ? "This talent accepted the invitation and is ready for the booking conversation."
                                : "This applicant has already been declined for this gig."}
                          </Text>
                        </View>
                      )}
                      <View style={[styles.followupActions, ["invited", "invite_accepted"].includes(interest.status) ? styles.followupActionsRow : undefined]}>
                        <View style={styles.followupActionPrimary}>
                          <SecondaryButton
                            label="View profile"
                            onPress={() => {
                              setProfileTarget(interest);
                            }}
                          />
                        </View>
                        {["invited", "invite_accepted"].includes(interest.status) ? (
                          interest.has_active_booking ? (
                            <View style={[styles.convertBookingButton, styles.convertBookingButtonDisabled]}>
                              <Text style={styles.convertBookingButtonLabelMuted}>Booked</Text>
                            </View>
                          ) : (
                            interest.status === "invited" ? (
                              <View style={[styles.convertBookingButton, styles.convertBookingButtonDisabled]}>
                                <Text style={styles.convertBookingButtonLabelMuted}>Waiting for acceptance</Text>
                              </View>
                            ) : (
                              <Pressable
                                style={styles.convertBookingButton}
                                onPress={() => {
                                  setSelectedInterest(interest);
                                  setConvertDepositCustomized(false);
                                  setConvertForm(buildConvertForm(interest.proposed_amount || ""));
                                }}
                              >
                                <Text style={styles.convertBookingButtonLabel}>Book</Text>
                              </Pressable>
                            )
                          )
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}

              {gigDetailError ? <Text style={styles.error}>{gigDetailError}</Text> : null}
            </ScrollView>
          ) : (
            <Text style={styles.helperSubtext}>Loading gig details...</Text>
          )}
        </View>
      ) : null}

      {selectedInterest ? (
        <View style={styles.detailScreen}>
          <View style={styles.convertModal}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleGroup}>
                <View style={styles.modalAccentBar} />
                <Text style={styles.modalTitle}>Booking offer</Text>
              </View>
              <Pressable
                onPress={() => {
                  setSelectedInterest(null);
                  setOrganizerGigOpen(true);
                }}
                style={styles.detailBackButton}
                accessibilityRole="button"
                accessibilityLabel="Back to applicants"
              >
                <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
              </Pressable>
            </View>
            {selectedInterest ? (
              <ScrollView contentContainerStyle={styles.convertModalContent}>
                <View style={styles.convertCard}>
                  <Text style={styles.interestName}>Create booking offer for {selectedInterest.display_name || selectedInterest.talent_username}</Text>
                  <Text style={styles.convertIntro}>
                    Send the amount and payment split in one offer. The talent can accept, counter, or decline these terms before booking moves forward.
                  </Text>
                  <View style={styles.payoutContractNote}>
                    <MaterialCommunityIcons name="information-outline" size={18} color={theme.colors.gold[600]} />
                    <Text style={styles.payoutContractText}>
                      Payout requirement: the talent must receive at least GHS 1.00 after platform fees. Set the quoted amount high enough to meet this minimum.
                    </Text>
                  </View>
                  <TextField
                    label="Quoted amount"
                    value={convertForm.quotedAmount}
                    onChangeText={(value) => {
                      setGigDetailError(null);
                      setConvertForm((current) => syncQuoteAmount({ ...current, quotedAmount: value }, !convertDepositCustomized));
                    }}
                    keyboardType="phone-pad"
                    helperText="Total amount you are offering for this engagement."
                  />
                  <TextField
                    label="Deposit amount"
                    value={convertForm.depositAmount}
                    onChangeText={(value) => {
                      setGigDetailError(null);
                      setConvertDepositCustomized(true);
                      setConvertForm((current) => syncDepositAmount({ ...current, depositAmount: value }));
                    }}
                    keyboardType="phone-pad"
                    helperText="Suggested 40% upfront; it updates with the quote until you change it."
                  />
                  <TextField
                    label="Balance amount"
                    value={convertForm.balanceAmount}
                    onChangeText={() => undefined}
                    editable={false}
                    keyboardType="phone-pad"
                    helperText="Calculated automatically as quoted amount minus deposit."
                  />
                  {convertForm.quotedAmount && convertForm.depositAmount && convertForm.balanceAmount ? (
                    <View style={styles.convertSummaryCard}>
                      <Text style={styles.convertSummaryLabel}>Payment split</Text>
                      <Text style={styles.convertSummaryValue}>
                        GHS {convertForm.depositAmount} deposit + GHS {convertForm.balanceAmount} balance
                      </Text>
                      <Text style={styles.convertSummaryBody}>Total: GHS {convertForm.quotedAmount}. The split must equal the quoted amount.</Text>
                    </View>
                  ) : null}
                  <TextField
                    label="Booking notes"
                    value={convertForm.notes}
                    onChangeText={(value) => setConvertForm((current) => ({ ...current, notes: value }))}
                    multiline
                    helperText="Optional details like rehearsal expectation, arrival time, or performance notes."
                  />
                  <PrimaryButton
                    label={submitting ? "Creating..." : "Create booking offer"}
                    onPress={() => {
                      void handleConvertInterest();
                    }}
                  />
                </View>
              </ScrollView>
            ) : null}
          </View>
        </View>
      ) : null}

      <AppModal
        transparent
        animationType="fade"
        visible={Boolean(decisionTarget)}
        onRequestClose={() => {
          setDecisionTarget(null);
          setOrganizerGigOpen(true);
        }}
      >
        <ModalSurface style={styles.confirmOverlay}>
          <View style={styles.confirmCard}>
            <Text style={styles.confirmTitle}>
              {decisionTarget ? getDecisionCopy(decisionTarget.status).title : "Confirm action"}
            </Text>
            <Text style={styles.confirmBody}>
              {decisionTarget ? getDecisionCopy(decisionTarget.status).body : ""}
            </Text>
            <View style={styles.confirmActions}>
              <SecondaryButton
                label="Cancel"
                onPress={() => {
                  setDecisionTarget(null);
                  setOrganizerGigOpen(true);
                }}
              />
              <PrimaryButton
                label={submitting ? "Applying..." : "Confirm"}
                onPress={() => {
                  if (!decisionTarget) return;
                  void (async () => {
                    const target = decisionTarget;
                    setDecisionTarget(null);
                    setOrganizerGigOpen(true);
                    await handleInterestStatus(target.interest, target.status);
                  })();
                }}
              />
            </View>
          </View>
        </ModalSurface>
      </AppModal>

      {profileTarget ? (
        <View style={styles.detailScreen}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleGroup}>
              <View style={styles.modalAccentBar} />
              <Text style={styles.modalTitle}>Talent profile</Text>
            </View>
            <Pressable
              onPress={() => {
                setProfileTarget(null);
                setOrganizerGigOpen(true);
              }}
              style={styles.detailBackButton}
              accessibilityRole="button"
              accessibilityLabel="Back to applicants"
            >
              <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.modalForm}>
            {viewedTalentProfile ? (
              <View style={styles.profilePreviewCard}>
                <View style={styles.profilePreviewHeader}>
                  <ProfileAvatar
                    label={viewedTalentProfile.display_name || viewedTalentProfile.stage_name || viewedTalentProfile.username}
                    imageUri={viewedTalentProfile.profile_image_url || profileTarget?.profile_image_url}
                    size={72}
                    borderRadius={theme.radius.xl}
                  />
                  <View style={styles.profilePreviewHeaderText}>
                    <Text style={styles.interestName}>
                      {viewedTalentProfile.display_name || viewedTalentProfile.stage_name || viewedTalentProfile.username}
                    </Text>
                    <Text style={styles.profilePreviewMeta}>
                      {viewedTalentProfile.primary_category?.name || "Creative talent"} • {[viewedTalentProfile.city, viewedTalentProfile.region].filter(Boolean).join(", ") || "Location not set"}
                    </Text>
                  </View>
                </View>
                <Text style={styles.profilePreviewBody}>
                  {viewedTalentProfile.bio || "This talent has not added a bio yet."}
                </Text>
                <View style={styles.profilePreviewStats}>
                  <View style={styles.profilePreviewStat}>
                    <Text style={styles.profilePreviewStatValue}>
                      {viewedTalentProfile.years_of_experience ? `${viewedTalentProfile.years_of_experience}` : "0"}
                    </Text>
                    <Text style={styles.profilePreviewStatLabel}>Years</Text>
                  </View>
                  <View style={styles.profilePreviewStat}>
                    <Text style={styles.profilePreviewStatValue}>{viewedTalentProfile.booking_count}</Text>
                    <Text style={styles.profilePreviewStatLabel}>Bookings</Text>
                  </View>
                  <View style={styles.profilePreviewStat}>
                    <Text style={styles.profilePreviewStatValue}>{Number(viewedTalentProfile.average_rating || 0).toFixed(1)}</Text>
                    <Text style={styles.profilePreviewStatLabel}>Rating</Text>
                  </View>
                </View>
                <Text style={styles.profilePreviewRate}>
                  {viewedTalentProfile.fixed_price_min && viewedTalentProfile.fixed_price_max
                    ? `Typical range: GHS ${Number(viewedTalentProfile.fixed_price_min).toLocaleString()} - ${Number(viewedTalentProfile.fixed_price_max).toLocaleString()}`
                    : viewedTalentProfile.fixed_price_min
                      ? `Typical range: from GHS ${Number(viewedTalentProfile.fixed_price_min).toLocaleString()}`
                      : "Pricing available on request"}
                </Text>
                {viewedTalentDetail?.contact && (viewedTalentDetail.contact.phone || viewedTalentDetail.contact.email) ? (
                  <View style={styles.profileContactCard}>
                    <Text style={styles.profilePreviewSectionTitle}>Contact details</Text>
                    {viewedTalentDetail.contact.phone ? <Text style={styles.profilePreviewMeta}>Phone: {formatPhone(viewedTalentDetail.contact.phone)}</Text> : null}
                    {viewedTalentDetail.contact.email ? <Text style={styles.profilePreviewMeta}>Email: {viewedTalentDetail.contact.email}</Text> : null}
                  </View>
                ) : null}
                {viewedTalentDetail?.media?.length ? (
                  <View style={styles.profilePortfolioCard}>
                    <Text style={styles.profilePreviewSectionTitle}>Portfolio</Text>
                    <Text style={styles.profilePreviewMeta}>{viewedTalentDetail.media.length} sample{viewedTalentDetail.media.length === 1 ? "" : "s"} available</Text>
                    {viewedTalentDetail.media.slice(0, 4).map((media) => (
                      <View key={media.id} style={styles.profilePortfolioRow}>
                        <MaterialCommunityIcons
                          name={media.media_type === "video" ? "play-circle-outline" : media.media_type === "audio" ? "waveform" : "image-outline"}
                          size={18}
                          color={theme.semanticColors.primary}
                        />
                        <Text style={styles.profilePreviewMeta} numberOfLines={1}>{media.title || `${media.media_type} sample`}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </View>
            ) : (
              <Text style={styles.helperSubtext}>Talent profile details are not available yet.</Text>
            )}
          </ScrollView>
        </View>
      ) : null}
    </Screen>
  );

  async function openEditGig(gig: GigListItem) {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const detail = await api.gigDetail(token, gig.id);
      setEditingGigId(detail.id);
      setForm({
        title: detail.title,
        description: detail.description,
        eventDate: detail.event_date,
        startTime: detail.start_time?.slice(0, 5) || "",
        endTime: detail.end_time?.slice(0, 5) || "",
        city: detail.city,
        region: detail.region,
        customRegion: "",
        venueName: detail.venue_name,
        venueAddress: detail.venue_address,
        budgetMin: detail.budget_min || "",
        budgetMax: detail.budget_max || "",
      });
      setSelectedCategoryIds(detail.required_categories.map((category) => category.id));
      setComposerOpen(true);
    } catch (caught) {
      setSubmitError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to load this gig for editing.");
    } finally {
      setSubmitting(false);
    }
  }

  async function openDeleteGig(gigId: string) {
    const gig = renderedGigs.find((item) => item.id === gigId);
    if (gig) {
      setDeleteError(null);
      setDeleteGigTarget(gig);
    }
  }

  async function openOrganizerGig(gigId: string) {
    setOrganizerGigOpen(true);
    setGigDetailError(null);
    setGigDetail(null);
    setSelectedInterest(null);
    setActiveApplicantTab("interested");
    try {
      const detail = await api.gigDetail(token, gigId);
      const nextTab = ["Booking in progress", "Talent ready for booking"].includes(detail.availability_label) || detail.interests.some((interest) => interest.status === "invite_accepted")
        ? "accepted"
        : detail.interests.some((interest) => interest.status === "invited")
          ? "invited"
          : detail.interests.some((interest) => interest.status === "shortlisted")
            ? "shortlisted"
            : "interested";
      setActiveApplicantTab(nextTab);
      setGigDetail(detail);
    } catch (caught) {
      setGigDetailError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to load gig details.");
    }
  }

  async function handleInterestStatus(interest: GigInterestItem, status: "shortlisted" | "invited" | "declined") {
    setSubmitting(true);
    setGigDetailError(null);
    try {
      const response = (await api.updateGigInterestStatus(token, interest.id, { status })) as {
        conversation?: { id: string } | null;
      };
      if (gigDetail) {
        const detail = await api.gigDetail(token, gigDetail.id);
        setGigDetail(detail);
      }
      setActiveApplicantTab(status);
      if (response?.conversation) {
        setFocusedConversationId(response.conversation.id);
        setHandoffMessage(`Conversation is ready after you ${status} this talent.`);
      }
      await marketplace.refresh();
    } catch (caught) {
      setGigDetailError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to update interest.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConvertInterest() {
    if (!selectedInterest || !gigDetail) return;
    const quoted = Number(convertForm.quotedAmount);
    const deposit = Number(convertForm.depositAmount || "0");
    const balance = Number(convertForm.balanceAmount || "0");

    if (!convertForm.quotedAmount || Number.isNaN(quoted) || quoted <= 0) {
      setGigDetailError("Quoted amount must be greater than zero.");
      return;
    }
    if (Number.isNaN(deposit) || deposit < 0) {
      setGigDetailError("Deposit amount cannot be negative.");
      return;
    }
    if (Number.isNaN(balance) || balance < 0) {
      setGigDetailError("Balance amount cannot be negative.");
      return;
    }
    if (Math.abs(deposit + balance - quoted) > 0.009) {
      setGigDetailError("Deposit and balance must add up to the quoted amount.");
      return;
    }

    setSubmitting(true);
    setGigDetailError(null);
    try {
      const response = (await api.convertGigInterestToBooking(token, selectedInterest.id, {
        quoted_amount: convertForm.quotedAmount || undefined,
        deposit_amount: convertForm.depositAmount || undefined,
        balance_amount: convertForm.balanceAmount || undefined,
        notes: convertForm.notes || undefined,
      })) as {
        booking?: { id: string };
        conversation?: { id: string } | null;
      };
      const detail = await api.gigDetail(token, gigDetail.id);
      setGigDetail(detail);
      setSelectedInterest(null);
      setOrganizerGigOpen(true);
      if (response.booking?.id) {
        setFocusedBookingId(response.booking.id);
      }
      if (response.conversation?.id) {
        setFocusedConversationId(response.conversation.id);
      }
      setHandoffMessage("Booking request created from this gig interest.");
      await marketplace.refresh();
    } catch (caught) {
      setGigDetailError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to convert interest.");
    } finally {
      setSubmitting(false);
    }
  }
}

const DEFAULT_DEPOSIT_RATIO = 0.4;

type ConvertForm = {
  quotedAmount: string;
  depositAmount: string;
  balanceAmount: string;
  notes: string;
};

function syncQuoteAmount(form: ConvertForm, useSuggestedDeposit: boolean) {
  if (!form.quotedAmount.trim()) {
    return { ...form, depositAmount: "", balanceAmount: "" };
  }

  const quoted = Number(form.quotedAmount);
  const depositAmount = useSuggestedDeposit
    ? Number.isFinite(quoted) && quoted > 0
      ? formatAmount(quoted * DEFAULT_DEPOSIT_RATIO)
      : ""
    : form.depositAmount;
  return syncDepositAmount({ ...form, depositAmount });
}

function syncDepositAmount(form: ConvertForm) {
  const quoted = Number(form.quotedAmount);
  const deposit = Number(form.depositAmount);

  if (Number.isFinite(quoted) && Number.isFinite(deposit) && form.quotedAmount && form.depositAmount && deposit <= quoted) {
    const remaining = quoted - deposit;
    return {
      ...form,
      balanceAmount: formatAmount(remaining),
    };
  }

  return { ...form, balanceAmount: "" };
}

function buildConvertForm(quotedAmount: string) {
  return syncQuoteAmount({
    quotedAmount,
    depositAmount: quotedAmount ? formatAmount(Number(quotedAmount) * DEFAULT_DEPOSIT_RATIO) : "",
    balanceAmount: "",
    notes: "",
  }, true);
}

function formatAmount(value: number) {
  return Number.isFinite(value) ? String(Math.round(value * 100) / 100) : "";
}

function formatPhone(phone: string) {
  const normalized = phone.replace(/[^\d+]/g, "");
  if (normalized.startsWith("233") && !normalized.startsWith("+")) return `+${normalized}`;
  if (normalized.startsWith("0") && normalized.length === 10) return `+233 ${normalized.slice(1)}`;
  return phone;
}

function findBookingForGig(gigId: string, gig: GigListItem, bookings: BookingItem[]) {
  return bookings.find((booking) => {
    if (booking.gig) return booking.gig === gigId && !["cancelled", "refunded", "completed"].includes(booking.status);
    return booking.title === gig.title && booking.event_date === gig.event_date && !["cancelled", "refunded", "completed"].includes(booking.status);
  }) ?? null;
}

const styles = StyleSheet.create({
  heroActions: {
    gap: theme.spacing[2],
  },
  section: {
    gap: theme.spacing[3],
  },
  list: {
    gap: theme.spacing[2],
  },
  gigListItem: {
    gap: theme.spacing[2],
  },
  gigActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: theme.spacing[2],
  },
  gigActionButton: {
    minHeight: 36,
    paddingHorizontal: theme.spacing[3],
    borderRadius: theme.radius.pill,
    borderWidth: 1,
    borderColor: theme.colors.teal[300],
    backgroundColor: theme.semanticColors.infoSoft,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
  },
  gigActionLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.primary,
  },
  gigDeleteButton: {
    borderColor: theme.colors.ember[300],
    backgroundColor: theme.semanticColors.dangerSoft,
  },
  gigDeleteLabel: {
    color: theme.colors.ember[600],
  },
  modalScreen: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing[4],
    gap: theme.spacing[4],
  },
  detailScreen: {
    flex: 1,
    minHeight: 700,
    backgroundColor: theme.semanticColors.background,
    paddingTop: theme.spacing[4],
  },
  detailBackButton: {
    width: 40,
    height: 40,
    borderRadius: theme.radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  modalKeyboard: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: theme.spacing[4],
    borderBottomWidth: 1,
    borderBottomColor: theme.semanticColors.borderSoft,
  },
  modalTitleGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  modalAccentBar: {
    width: 4,
    height: 24,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.semanticColors.primary,
  },
  modalTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size["2xl"],
    color: theme.semanticColors.textPrimary,
  },
  modalForm: {
    gap: theme.spacing[4],
    paddingTop: theme.spacing[4],
    paddingBottom: theme.spacing[10],
  },
  fieldGroupCard: {
    borderRadius: 0,
    borderTopWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    paddingTop: theme.spacing[4],
    gap: theme.spacing[4],
  },
  fieldGroupLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  categoryChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  categoryChip: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.colors.stone[100],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  categoryChipActive: {
    backgroundColor: theme.semanticColors.primary,
    borderColor: theme.semanticColors.primary,
  },
  categoryChipLabel: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  categoryChipLabelActive: {
    color: theme.semanticColors.textOnDark,
  },
  budgetRow: {
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  budgetField: {
    flex: 1,
  },
  timeRow: {
    flexDirection: "column",
    gap: theme.spacing[3],
  },
  formBottomSpacer: {
    height: theme.spacing[4],
  },
  error: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.danger,
  },
  helperText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  helperSubtext: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textMuted,
  },
  statusSection: {
    gap: theme.spacing[3],
  },
  statusSectionTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  handoffCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.infoSoft,
    borderWidth: 1,
    borderColor: theme.colors.teal[300],
    gap: theme.spacing[2],
  },
  handoffTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  handoffBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  handoffLink: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.primary,
  },
  interestCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[3],
  },
  interestHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  interestHeaderText: {
    flex: 1,
    gap: theme.spacing[1],
  },
  interestName: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  interestMeta: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  interestNote: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  decisionRow: {
    flexDirection: "row",
    gap: theme.spacing[3],
    marginTop: theme.spacing[2],
  },
  decisionButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: theme.radius.lg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing[3],
  },
  decisionButtonShortlist: {
    backgroundColor: theme.semanticColors.warningSoft,
    borderWidth: 1,
    borderColor: theme.colors.gold[300],
  },
  decisionButtonInvite: {
    backgroundColor: theme.semanticColors.infoSoft,
    borderWidth: 1,
    borderColor: theme.colors.teal[300],
  },
  decisionButtonDecline: {
    backgroundColor: theme.semanticColors.dangerSoft,
    borderWidth: 1,
    borderColor: theme.colors.ember[300],
  },
  decisionButtonCurrentState: {
    backgroundColor: theme.colors.stone[100],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  decisionButtonLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
  },
  decisionButtonLabelDark: {
    color: theme.colors.ink[900],
  },
  decisionLockedCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.colors.stone[100],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[1],
  },
  decisionLockedTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  decisionLockedBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  followupActions: {
    gap: theme.spacing[4],
    marginTop: theme.spacing[3],
  },
  followupActionsRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: theme.spacing[5],
  },
  followupActionPrimary: {
    flex: 1,
  },
  convertBookingButton: {
    flex: 1,
    minHeight: theme.layout.buttonHeight,
    borderRadius: theme.radius.pill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing[4],
    backgroundColor: theme.colors.teal[600],
    borderWidth: 1,
    borderColor: theme.colors.teal[600],
  },
  convertBookingButtonDisabled: {
    backgroundColor: theme.colors.stone[100],
    borderColor: theme.semanticColors.borderSoft,
  },
  convertBookingButtonLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textOnDark,
    letterSpacing: 0.2,
  },
  convertBookingButtonLabelMuted: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textMuted,
    letterSpacing: 0.2,
  },
  convertCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[4],
  },
  convertOverlay: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
  },
  convertModal: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
    paddingHorizontal: 0,
    paddingTop: theme.spacing[6],
    gap: theme.spacing[4],
  },
  convertModalContent: {
    gap: theme.spacing[4],
  },
  convertIntro: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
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
    flex: 1,
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.colors.gold[600],
  },
  convertSummaryCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[1],
  },
  convertSummaryLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  convertSummaryValue: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  convertSummaryBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  gigContextCard: {
    borderRadius: theme.radius.xl,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.accentSoft,
    borderWidth: 1,
    borderColor: theme.colors.gold[300],
    gap: theme.spacing[1],
  },
  talentGigDetailStack: {
    gap: theme.spacing[4],
  },
  talentGigHeroCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[3],
  },
  talentGigHeroTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: theme.spacing[3],
  },
  talentGigHeroText: {
    flex: 1,
    gap: theme.spacing[1],
  },
  talentGigUrgencyPill: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: 6,
    backgroundColor: theme.semanticColors.surfaceMuted,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  talentGigUrgencyPillUrgent: {
    backgroundColor: theme.semanticColors.warningSoft,
    borderColor: theme.colors.gold[300],
  },
  talentGigUrgencyLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
  },
  talentGigUrgencyLabelUrgent: {
    color: theme.colors.gold[600],
  },
  talentGigFactsRow: {
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  talentGigFactCard: {
    flex: 1,
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surfaceMuted,
    gap: theme.spacing[1],
  },
  talentGigFactCardFull: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.surfaceMuted,
    gap: theme.spacing[1],
  },
  talentGigFactLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  talentGigFactValue: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textPrimary,
  },
  talentGigBudgetValue: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  talentGigSectionCard: {
    borderRadius: 0,
    paddingVertical: theme.spacing[4],
    borderTopWidth: 1,
    borderTopColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[3],
  },
  talentGigContactCard: {
    marginTop: theme.spacing[2],
    padding: theme.spacing[3],
    borderRadius: theme.radius.md,
    backgroundColor: theme.semanticColors.infoSoft,
    gap: theme.spacing[1],
  },
  talentGigSectionTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  talentGigCategoryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  talentGigCategoryChip: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: 6,
    backgroundColor: theme.semanticColors.surfaceMuted,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  talentGigCategoryLabel: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
  },
  gigContextTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textPrimary,
  },
  gigContextMeta: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  gigDetailBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  talentStatusCard: {
    borderRadius: theme.radius.lg,
    padding: theme.spacing[4],
    backgroundColor: theme.semanticColors.infoSoft,
    borderWidth: 1,
    borderColor: theme.colors.teal[300],
    gap: theme.spacing[2],
  },
  talentStatusLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.primary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  talentStatusValue: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  talentStatusBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  invitationResponseRow: {
    flexDirection: "row",
    gap: theme.spacing[2],
    marginTop: theme.spacing[2],
  },
  invitationResponseButton: {
    flex: 1,
    minHeight: 44,
    borderRadius: theme.radius.lg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing[3],
    borderWidth: 1,
  },
  invitationAcceptButton: {
    backgroundColor: theme.colors.teal[600],
    borderColor: theme.colors.teal[600],
  },
  invitationDeclineButton: {
    backgroundColor: theme.semanticColors.surface,
    borderColor: theme.semanticColors.borderStrong,
  },
  invitationAcceptLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textOnDark,
  },
  invitationDeclineLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textSecondary,
  },
  confirmOverlay: {
    flex: 1,
    backgroundColor: theme.semanticColors.overlay,
    alignItems: "center",
    justifyContent: "center",
    padding: theme.spacing[5],
  },
  confirmCard: {
    width: "100%",
    borderRadius: theme.radius.xl,
    backgroundColor: theme.semanticColors.surface,
    padding: theme.spacing[5],
    gap: theme.spacing[4],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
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
  profilePreviewCard: {
    borderRadius: theme.radius.xl,
    padding: theme.spacing[5],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[3],
    ...theme.shadows.card,
  },
  profilePreviewHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[4],
  },
  profilePreviewHeaderText: {
    flex: 1,
    gap: theme.spacing[1],
  },
  profilePreviewMeta: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  profilePreviewBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  profilePreviewStats: {
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  profilePreviewStat: {
    flex: 1,
    borderRadius: theme.radius.lg,
    padding: theme.spacing[3],
    backgroundColor: theme.semanticColors.surfaceMuted,
    gap: theme.spacing[1],
  },
  profilePreviewStatValue: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.lg,
    color: theme.semanticColors.textPrimary,
  },
  profilePreviewStatLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
  },
  profilePreviewRate: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.colors.ember[600],
  },
  profileContactCard: {
    gap: theme.spacing[1],
    paddingTop: theme.spacing[3],
    borderTopWidth: 1,
    borderTopColor: theme.semanticColors.borderSoft,
  },
  profilePortfolioCard: {
    gap: theme.spacing[2],
    paddingTop: theme.spacing[3],
    borderTopWidth: 1,
    borderTopColor: theme.semanticColors.borderSoft,
  },
  profilePreviewSectionTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  profilePortfolioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
});
