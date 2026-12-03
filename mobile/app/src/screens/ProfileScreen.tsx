import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { Image, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { UserRole } from "../AppShell";
import { PrimaryButton } from "../components/PrimaryButton";
import { AppModal } from "../components/AppModal";
import { Screen } from "../components/Screen";
import { SectionHeader } from "../components/SectionHeader";
import { SecondaryButton } from "../components/SecondaryButton";
import { TextField } from "../components/TextField";
import { ModalCloseButton } from "../components/ModalCloseButton";
import { ModalSurface } from "../components/ModalSurface";
import { PageHeader } from "../components/PageHeader";
import { useMarketplaceData } from "../hooks/useMarketplaceData";
import { api } from "../services/api";
import { ApiError } from "../services/api/client";
import { PayoutRecipient, TalentMediaItem, UserSummary } from "../services/api/types";
import { theme } from "../theme/theme";

type ProfileScreenProps = {
  role: UserRole | null;
  currentUser: UserSummary;
  token: string;
  onWorkspacePress?: () => void;
  onOpenWallet?: () => void;
  onExit: () => void;
  onSignOut: () => void;
  onNavigateTab: (tab: "discover" | "gigs" | "messages" | "bookings" | "profile") => void;
  focusedConversationId: string | null;
  setFocusedConversationId: (conversationId: string | null) => void;
  focusedBookingId: string | null;
  setFocusedBookingId: (bookingId: string | null) => void;
  marketplace: ReturnType<typeof useMarketplaceData>;
};

type ProfileCategory = "account" | "location" | "professional" | "payouts";

function profileCategoryLabel(category: ProfileCategory) {
  switch (category) {
    case "location":
      return "Location";
    case "professional":
      return "Professional details";
    case "payouts":
      return "Payout details";
    default:
      return "Account information";
  }
}

export function ProfileScreen({ role, token, onWorkspacePress, onOpenWallet, onSignOut, marketplace }: ProfileScreenProps) {
  const { width } = useWindowDimensions();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<"basic" | "portfolio">("basic");
  const [profileCategory, setProfileCategory] = useState<ProfileCategory | null>(null);
  const [portfolioOpen, setPortfolioOpen] = useState(false);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);
  const [savingPortfolio, setSavingPortfolio] = useState(false);
  const [savingProfilePhoto, setSavingProfilePhoto] = useState(false);
  const [localProfilePhotoUri, setLocalProfilePhotoUri] = useState<string | null>(null);
  const [pendingProfilePhoto, setPendingProfilePhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [payoutRecipient, setPayoutRecipient] = useState<PayoutRecipient | null>(null);
  const [savingPayoutRecipient, setSavingPayoutRecipient] = useState(false);
  const [payoutForm, setPayoutForm] = useState({
    recipientType: "mobile_money" as PayoutRecipient["recipient_type"],
    displayName: marketplace.me?.profile?.display_name || "",
    accountNumber: "",
    bankCode: "",
  });
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteAccountPassword, setDeleteAccountPassword] = useState("");
  const [deleteAccountError, setDeleteAccountError] = useState<string | null>(null);
  const [deleteAccountSubmitting, setDeleteAccountSubmitting] = useState(false);
  const [portfolioFilter, setPortfolioFilter] = useState<"all" | "image" | "video" | "audio" | "link">("all");
  const [portfolioEntryMode, setPortfolioEntryMode] = useState<"upload" | "link">("upload");
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [form, setForm] = useState({
    displayName: marketplace.me?.profile?.display_name || "",
    bio: marketplace.me?.profile?.bio || "",
    city: marketplace.me?.profile?.city || "",
    region: marketplace.me?.profile?.region || "",
    organizationName: marketplace.me?.organizer_profile?.organization_name || "",
    organizationLocation: marketplace.me?.organizer_profile?.location || "",
    organizationDescription: marketplace.me?.organizer_profile?.description || "",
    stageName: marketplace.talentProfile?.stage_name || "",
    yearsOfExperience: marketplace.talentProfile?.years_of_experience ? String(marketplace.talentProfile.years_of_experience) : "",
    fixedPriceMin: marketplace.talentProfile?.fixed_price_min || "",
    fixedPriceMax: marketplace.talentProfile?.fixed_price_max || "",
  });
  const [selectedSkillCategoryIds, setSelectedSkillCategoryIds] = useState<string[]>([]);
  const [portfolioForm, setPortfolioForm] = useState({
    mediaType: "image",
    title: "",
    description: "",
    visibility: "public",
    storageUrl: "",
  });
  const portfolioLimits = {
    image: 8 * 1024 * 1024,
    audio: 20 * 1024 * 1024,
    video: 60 * 1024 * 1024,
  } as const;
  const portfolioItems = useMemo(
    () => [...marketplace.talentMedia].sort((left, right) => right.created_at.localeCompare(left.created_at)),
    [marketplace.talentMedia],
  );
  const filteredPortfolioItems = useMemo(
    () =>
      portfolioItems.filter((item) =>
        portfolioFilter === "all" ? true : portfolioFilter === "link" ? isHostedLinkItem(item) : item.media_type === portfolioFilter,
      ),
    [portfolioFilter, portfolioItems],
  );
  const selectedMedia = useMemo(
    () => portfolioItems.find((item) => item.id === selectedMediaId) ?? null,
    [portfolioItems, selectedMediaId],
  );
  const portfolioCounts = useMemo(
    () => ({
      all: portfolioItems.length,
      image: portfolioItems.filter((item) => item.media_type === "image").length,
      video: portfolioItems.filter((item) => item.media_type === "video").length,
      audio: portfolioItems.filter((item) => item.media_type === "audio").length,
      link: portfolioItems.filter((item) => isHostedLinkItem(item)).length,
    }),
    [portfolioItems],
  );
  const tileGap = theme.spacing[2];
  const tileWidth = Math.max(Math.floor((width - theme.layout.screenPadding * 2 - tileGap * 2) / 3), 92);
  const profileImageUri = localProfilePhotoUri || marketplace.me?.profile?.profile_image_url || null;

  useEffect(() => {
    setForm({
      displayName: marketplace.me?.profile?.display_name || "",
      bio: marketplace.me?.profile?.bio || "",
      city: marketplace.me?.profile?.city || "",
      region: marketplace.me?.profile?.region || "",
      organizationName: marketplace.me?.organizer_profile?.organization_name || "",
      organizationLocation: marketplace.me?.organizer_profile?.location || "",
      organizationDescription: marketplace.me?.organizer_profile?.description || "",
      stageName: marketplace.talentProfile?.stage_name || "",
      yearsOfExperience: marketplace.talentProfile?.years_of_experience ? String(marketplace.talentProfile.years_of_experience) : "",
      fixedPriceMin: marketplace.talentProfile?.fixed_price_min || "",
      fixedPriceMax: marketplace.talentProfile?.fixed_price_max || "",
    });
    if (role === "talent") {
      const categoryIds = new Set<string>((marketplace.talentProfile?.skills || []).map((item) => item.id));
      if (marketplace.talentProfile?.primary_category) {
        categoryIds.add(marketplace.talentProfile.primary_category);
      }
      setSelectedSkillCategoryIds(Array.from(categoryIds));
    }
  }, [marketplace.me, marketplace.talentProfile, role]);

  useEffect(() => {
    setProfileCategory("account");
  }, [role]);

  useEffect(() => {
    if (marketplace.me?.profile?.profile_image_url) {
      setLocalProfilePhotoUri(marketplace.me.profile.profile_image_url);
    }
  }, [marketplace.me?.profile.profile_image_url]);

  useEffect(() => {
    if (role !== "talent") {
      setPayoutRecipient(null);
      return;
    }
    void api.payoutRecipient(token).then(setPayoutRecipient).catch(() => setPayoutRecipient(null));
  }, [role, token]);

  useEffect(() => {
    if (!payoutForm.displayName && marketplace.me?.profile?.display_name) {
      setPayoutForm((current) => ({ ...current, displayName: marketplace.me?.profile?.display_name || "" }));
    }
  }, [marketplace.me?.profile?.display_name, payoutForm.displayName]);

  useEffect(() => {
    if (!successMessage) return;
    const timeout = setTimeout(() => setSuccessMessage(null), 3000);
    return () => clearTimeout(timeout);
  }, [successMessage]);

  if (!role) {
    return (
      <Screen>
        <PageHeader
          title={marketplace.me?.profile?.display_name || marketplace.me?.username || "Your account"}
          body="Create a workspace when you are ready to apply for opportunities or organize an event."
          workspaceLabel="Account"
          onWorkspacePress={onWorkspacePress}
        />
        <View style={styles.accountActions}>
          <Text style={styles.accountActionsLabel}>Account actions</Text>
          <View style={styles.signOutRow}>
            <MaterialCommunityIcons name="logout-variant" size={18} color={theme.colors.ember[600]} />
            <Pressable onPress={onSignOut} style={styles.signOutButton}>
              <Text style={styles.signOutLabel}>Sign out</Text>
            </Pressable>
          </View>
          <View style={styles.signOutRow}>
            <MaterialCommunityIcons name="trash-can-outline" size={18} color={theme.semanticColors.danger} />
            <Pressable
              onPress={() => {
                setDeleteAccountError(null);
                setDeleteAccountPassword("");
                setDeleteAccountOpen(true);
              }}
              style={styles.signOutButton}
            >
              <Text style={styles.deleteAccountLabel}>Delete account</Text>
            </Pressable>
          </View>
        </View>
        <DeleteAccountModal
          visible={deleteAccountOpen}
          password={deleteAccountPassword}
          error={deleteAccountError}
          submitting={deleteAccountSubmitting}
          onChangePassword={setDeleteAccountPassword}
          onClose={() => setDeleteAccountOpen(false)}
          onConfirm={() => void handleDeleteAccount()}
        />
      </Screen>
    );
  }

  if (selectedMedia) {
    return (
      <PortfolioMediaDetailScreen
        media={selectedMedia}
        saving={savingPortfolio}
        onBack={() => setSelectedMediaId(null)}
        onDelete={(mediaId) => {
          void handleDeletePortfolio(mediaId);
          setSelectedMediaId(null);
        }}
      />
    );
  }

  return (
    <Screen>
      <PageHeader
        title={marketplace.me?.profile?.display_name || marketplace.me?.username || "Your profile"}
        body={
          role === "client"
            ? "Manage how your organization appears across bookings, gigs, and conversations."
            : "Manage how your talent profile appears across discovery, gigs, and bookings."
        }
        workspaceLabel={role === "client" ? "Organizer" : "Talent"}
        onWorkspacePress={onWorkspacePress}
      />

      <View style={styles.header}>
        <View style={styles.profileHeroRow}>
          <Pressable
            onPress={() => {
              void handleProfilePhotoPick();
            }}
            style={styles.avatarPressable}
          >
            {profileImageUri ? (
              <Image source={{ uri: profileImageUri }} style={styles.avatarImage} resizeMode="cover" />
            ) : (
              <View style={styles.avatarFallback}>
                <Text style={styles.avatarFallbackLabel}>
                  {getInitials(marketplace.me?.profile?.display_name || marketplace.me?.username || "Profile")}
                </Text>
              </View>
            )}
            <View style={styles.avatarCameraBadge}>
              <MaterialCommunityIcons name="camera-outline" size={16} color={theme.semanticColors.textOnDark} />
            </View>
          </Pressable>
          <View style={styles.avatarMeta}>
            <Text style={styles.avatarLabel}>{role === "client" ? "Organizer profile" : "Talent profile"}</Text>
            <Pressable
              onPress={() => {
                void (pendingProfilePhoto ? handleSaveProfilePhoto() : handleProfilePhotoPick());
              }}
              style={styles.avatarAction}
            >
              <Text style={styles.avatarActionLabel}>
                {savingProfilePhoto ? "Saving..." : pendingProfilePhoto ? "Save image" : "Choose image"}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      {onOpenWallet ? (
        <Pressable onPress={onOpenWallet} style={styles.walletLink}>
          <View style={styles.walletLinkIcon}>
            <MaterialCommunityIcons name="wallet-outline" size={20} color={theme.semanticColors.primary} />
          </View>
          <View style={styles.walletLinkCopy}>
            <Text style={styles.walletLinkTitle}>Wallet & payouts</Text>
            <Text style={styles.walletLinkBody}>Track received funds, pending settlement, and payout activity.</Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={21} color={theme.semanticColors.textMuted} />
        </Pressable>
      ) : null}

      <Pressable onPress={onSignOut} style={styles.signOutCard} accessibilityRole="button">
        <View style={styles.signOutCardIcon}>
          <MaterialCommunityIcons name="logout-variant" size={18} color={theme.colors.ember[600]} />
        </View>
        <View style={styles.walletLinkCopy}>
          <Text style={styles.signOutCardTitle}>Sign out</Text>
          <Text style={styles.walletLinkBody}>Leave this workspace on this device.</Text>
        </View>
        <MaterialCommunityIcons name="chevron-right" size={20} color={theme.colors.ember[600]} />
      </Pressable>

      {role === "talent" ? (
        <View style={styles.segmentedControl}>
          <Pressable
            onPress={() => {
              setActiveSection("basic");
              setProfileCategory(null);
            }}
            style={[styles.segmentButton, activeSection === "basic" ? styles.segmentButtonActive : undefined]}
          >
            <Text style={[styles.segmentLabel, activeSection === "basic" ? styles.segmentLabelActive : undefined]}>
              Basic info
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setActiveSection("portfolio");
              setProfileCategory(null);
            }}
            style={[styles.segmentButton, activeSection === "portfolio" ? styles.segmentButtonActive : undefined]}
          >
            <Text style={[styles.segmentLabel, activeSection === "portfolio" ? styles.segmentLabelActive : undefined]}>
              Portfolio
            </Text>
          </Pressable>
        </View>
      ) : null}

      {activeSection === "basic" && profileCategory === null ? (
        <View style={styles.profileCategoryList}>
          {(role === "talent"
            ? [
                ["account", "Account information", "Name, bio, and public identity", "account-outline"],
                ["location", "Location", "City and region", "map-marker-outline"],
                ["professional", "Professional details", "Stage name, experience, rates, and categories", "music-note-outline"],
                ["payouts", "Payout details", "Where approved earnings are sent", "bank-outline"],
              ]
            : [
                ["account", "Organization information", "Name and public description", "office-building-outline"],
                ["location", "Location", "Organization and contact location", "map-marker-outline"],
              ]
          ).map(([key, title, body, icon]) => (
            <Pressable
              key={key}
              onPress={() => setProfileCategory(key as ProfileCategory)}
              style={[styles.profileCategoryRow, profileCategory === key ? styles.profileCategoryRowActive : undefined]}
            >
              <View style={styles.profileCategoryIcon}>
                <MaterialCommunityIcons name={icon as keyof typeof MaterialCommunityIcons.glyphMap} size={19} color={theme.semanticColors.primary} />
              </View>
              <View style={styles.profileCategoryCopy}>
                <Text style={styles.profileCategoryTitle}>{title}</Text>
                <Text style={styles.profileCategoryBody}>{body}</Text>
              </View>
              <MaterialCommunityIcons name="chevron-right" size={20} color={theme.semanticColors.textMuted} />
            </Pressable>
          ))}
        </View>
      ) : null}

      {activeSection === "basic" && profileCategory !== null ? (
        <View style={styles.profileDetailHeader}>
          <Pressable onPress={() => setProfileCategory(null)} style={styles.profileBackButton} accessibilityRole="button">
            <MaterialCommunityIcons name="arrow-left" size={19} color={theme.semanticColors.textPrimary} />
            <Text style={styles.profileBackLabel}>Back to profile</Text>
          </Pressable>
          <Text style={styles.profileDetailTitle}>{profileCategoryLabel(profileCategory)}</Text>
        </View>
      ) : null}

      <ScrollView contentContainerStyle={styles.form}>
        {successMessage ? <Text style={styles.success}>{successMessage}</Text> : null}
        {profileCategory !== null && (role !== "talent" || activeSection === "basic") ? (
          <>
            {role === "client" && profileCategory === "account" ? (
              <>
                <TextField
                  label="Organization name"
                  value={form.organizationName}
                  onChangeText={(value) => setForm((current) => ({ ...current, organizationName: value }))}
                />
                <TextField
                  label="Organization description"
                  value={form.organizationDescription}
                  onChangeText={(value) => setForm((current) => ({ ...current, organizationDescription: value }))}
                  multiline
                />
              </>
            ) : null}
            {profileCategory === "account" ? (
              <>
                <TextField label={role === "client" ? "Contact display name" : "Display name"} value={form.displayName} onChangeText={(value) => setForm((current) => ({ ...current, displayName: value }))} />
                <TextField label="Bio" value={form.bio} onChangeText={(value) => setForm((current) => ({ ...current, bio: value }))} multiline />
              </>
            ) : null}
            {profileCategory === "location" ? (
              <>
                {role === "client" ? (
                  <TextField
                    label="Organization location"
                    value={form.organizationLocation}
                    onChangeText={(value) => setForm((current) => ({ ...current, organizationLocation: value }))}
                  />
                ) : null}
                <TextField label="City / Town" value={form.city} onChangeText={(value) => setForm((current) => ({ ...current, city: value }))} />
                <TextField label="Region / State / Province" value={form.region} onChangeText={(value) => setForm((current) => ({ ...current, region: value }))} />
              </>
            ) : null}
            {role === "talent" && profileCategory === "professional" ? (
              <>
                <TextField label="Stage name" value={form.stageName} onChangeText={(value) => setForm((current) => ({ ...current, stageName: value }))} />
                <TextField
                  label="Years of experience"
                  value={form.yearsOfExperience}
                  onChangeText={(value) => setForm((current) => ({ ...current, yearsOfExperience: value }))}
                  keyboardType="phone-pad"
                />
                <TextField
                  label="Starting fixed rate"
                  value={form.fixedPriceMin}
                  onChangeText={(value) => setForm((current) => ({ ...current, fixedPriceMin: value }))}
                  keyboardType="phone-pad"
                />
                <TextField
                  label="Highest fixed rate"
                  value={form.fixedPriceMax}
                  onChangeText={(value) => setForm((current) => ({ ...current, fixedPriceMax: value }))}
                  keyboardType="phone-pad"
                />
                <View style={styles.categorySection}>
                  <SectionHeader title="Talent categories" action={`${selectedSkillCategoryIds.length} selected`} />
                  <Text style={styles.categoryIntro}>These categories determine which gigs you’re eligible to see and respond to.</Text>
                  <View style={styles.categoryChips}>
                    {marketplace.categories.map((category) => {
                      const selected = selectedSkillCategoryIds.includes(category.id);
                      return (
                        <Pressable
                          key={category.id}
                          onPress={() => {
                            setSelectedSkillCategoryIds((current) =>
                              current.includes(category.id) ? current.filter((item) => item !== category.id) : [...current, category.id],
                            );
                          }}
                          style={[styles.categoryChip, selected ? styles.categoryChipActive : undefined]}
                        >
                          <Text style={[styles.categoryChipLabel, selected ? styles.categoryChipLabelActive : undefined]}>{category.name}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              </>
            ) : null}
            {role === "talent" && profileCategory === "payouts" ? (
              <View style={styles.payoutSection}>
                <SectionHeader title="Payout details" action={payoutRecipient ? "Connected" : "Not set"} />
                <Text style={styles.categoryIntro}>Add the mobile-money or bank account where approved earnings should be sent. Only masked details are shown after saving.</Text>
                <View style={styles.selectorRow}>
                  {(["mobile_money", "ghipss"] as const).map((recipientType) => (
                    <Pressable
                      key={recipientType}
                      onPress={() => setPayoutForm((current) => ({ ...current, recipientType }))}
                      style={[styles.selectorChip, payoutForm.recipientType === recipientType ? styles.selectorChipActive : undefined]}
                    >
                      <Text style={[styles.selectorChipLabel, payoutForm.recipientType === recipientType ? styles.selectorChipLabelActive : undefined]}>
                        {recipientType === "mobile_money" ? "Mobile money" : "Bank account"}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <TextField label="Account name" value={payoutForm.displayName} onChangeText={(value) => setPayoutForm((current) => ({ ...current, displayName: value }))} />
                <TextField
                  label={payoutForm.recipientType === "mobile_money" ? "Mobile-money number" : "Bank account number"}
                  value={payoutForm.accountNumber}
                  onChangeText={(value) => setPayoutForm((current) => ({ ...current, accountNumber: value }))}
                  keyboardType="phone-pad"
                />
                <TextField label="Paystack provider code" value={payoutForm.bankCode} onChangeText={(value) => setPayoutForm((current) => ({ ...current, bankCode: value }))} />
                <SecondaryButton label={savingPayoutRecipient ? "Saving payout details..." : payoutRecipient ? "Update payout details" : "Save payout details"} onPress={() => void handleSavePayoutRecipient()} />
              </View>
            ) : null}
          </>
        ) : null}
        {role === "talent" && activeSection === "portfolio" ? (
          <View style={styles.portfolioSection}>
            <SectionHeader title="Portfolio" action={`${portfolioItems.length} items`} />
            <View style={styles.portfolioHero}>
              <View style={styles.portfolioHeroHeader}>
                <View style={styles.portfolioHeroBadge}>
                  <MaterialCommunityIcons name="play-box-multiple-outline" size={18} color={theme.colors.gold[500]} />
                  <Text style={styles.portfolioHeroBadgeLabel}>Creator reel</Text>
                </View>
                <Pressable
                  onPress={() => {
                  setPortfolioError(null);
                  setPortfolioEntryMode("upload");
                  setPortfolioForm({
                    mediaType: "image",
                    title: "",
                      description: "",
                      visibility: "public",
                      storageUrl: "",
                    });
                    setPortfolioOpen(true);
                  }}
                  style={styles.addPortfolioButton}
                >
                  <MaterialCommunityIcons name="plus" size={18} color={theme.semanticColors.textOnDark} />
                  <Text style={styles.addPortfolioButtonLabel}>Upload</Text>
                </Pressable>
              </View>
              <Text style={styles.portfolioHeroTitle}>Show your strongest moments first.</Text>
              <Text style={styles.portfolioIntro}>
                Arrange clips and visuals like a performance reel so organizers can scan your work quickly before they book you.
              </Text>
              <View style={styles.portfolioStatsRow}>
                <View style={styles.portfolioStatCard}>
                  <Text style={styles.portfolioStatValue}>{portfolioCounts.video}</Text>
                  <Text style={styles.portfolioStatLabel}>Videos</Text>
                </View>
                <View style={styles.portfolioStatCard}>
                  <Text style={styles.portfolioStatValue}>{portfolioCounts.image}</Text>
                  <Text style={styles.portfolioStatLabel}>Photos</Text>
                </View>
                <View style={styles.portfolioStatCard}>
                  <Text style={styles.portfolioStatValue}>{portfolioCounts.audio}</Text>
                  <Text style={styles.portfolioStatLabel}>Audio</Text>
                </View>
                <View style={styles.portfolioStatCard}>
                  <Text style={styles.portfolioStatValue}>{portfolioCounts.link}</Text>
                  <Text style={styles.portfolioStatLabel}>Links</Text>
                </View>
              </View>
            </View>
            <View style={styles.portfolioFilterRow}>
              {([
                ["all", "All"],
                ["video", "Videos"],
                ["image", "Photos"],
                ["audio", "Audio"],
                ["link", "Links"],
              ] as const).map(([key, label]) => {
                const active = portfolioFilter === key;
                return (
                  <Pressable
                    key={key}
                    onPress={() => setPortfolioFilter(key)}
                    style={[styles.portfolioFilterChip, active ? styles.portfolioFilterChipActive : undefined]}
                  >
                    <Text style={[styles.portfolioFilterChipLabel, active ? styles.portfolioFilterChipLabelActive : undefined]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.portfolioGrid}>
              {filteredPortfolioItems.length === 0 ? (
                <View style={styles.portfolioEmptyState}>
                  <MaterialCommunityIcons name="image-multiple-outline" size={28} color={theme.colors.gold[500]} />
                  <Text style={styles.portfolioEmpty}>No media in this view yet. Upload a clip, photo, or audio sample to build your reel.</Text>
                </View>
              ) : null}
              {filteredPortfolioItems.map((item) => {
                const previewUrl = item.thumbnail_url || item.file_url || item.storage_url;
                const isImage = item.media_type === "image" && previewUrl;
                const isHostedLink = isHostedLinkItem(item);
                return (
                  <Pressable
                    key={item.id}
                    onPress={() => setSelectedMediaId(item.id)}
                    style={[styles.portfolioTile, { width: tileWidth, height: Math.round(tileWidth * 1.38) }]}
                  >
                    {isHostedLink ? (
                      <View style={styles.portfolioTileLinkCard}>
                        <View style={styles.portfolioLinkIconWrap}>
                          <MaterialCommunityIcons name="link-variant" size={24} color={theme.semanticColors.textOnDark} />
                        </View>
                        <Text style={styles.portfolioLinkLabel}>Hosted link</Text>
                        <Text style={styles.portfolioLinkUrl} numberOfLines={3}>
                          {item.storage_url}
                        </Text>
                      </View>
                    ) : isImage ? (
                      <Image source={{ uri: previewUrl }} style={styles.portfolioTileImage} resizeMode="cover" />
                    ) : (
                      <View style={[styles.portfolioTileFallback, item.media_type === "video" ? styles.portfolioTileVideo : styles.portfolioTileAudio]}>
                        <MaterialCommunityIcons
                          name={item.media_type === "video" ? "play-circle-outline" : "waveform"}
                          size={26}
                          color={theme.semanticColors.textOnDark}
                        />
                      </View>
                    )}
                    <View style={styles.portfolioTileOverlay}>
                      <View style={styles.portfolioTypeBadge}>
                        <MaterialCommunityIcons
                          name={
                            isHostedLink
                              ? "link-variant"
                              : item.media_type === "video"
                                ? "play"
                                : item.media_type === "audio"
                                  ? "music-note"
                                  : "image-outline"
                          }
                          size={14}
                          color={theme.semanticColors.textOnDark}
                        />
                        <Text style={styles.portfolioTypeBadgeLabel}>{isHostedLink ? "Link" : formatPortfolioType(item.media_type)}</Text>
                      </View>
                      <Text style={styles.portfolioTileTitle} numberOfLines={2}>
                        {item.title || "Portfolio sample"}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}
        {error ? <Text style={styles.error}>{error}</Text> : null}
        {profileCategory !== null && (role !== "talent" || activeSection === "basic") ? (
          <PrimaryButton
            label={saving ? "Saving..." : "Save profile"}
            onPress={() => {
              void handleSave();
            }}
          />
        ) : null}
      </ScrollView>

      <View style={styles.accountActions}>
        <Text style={styles.accountActionsLabel}>Account actions</Text>
        <Text style={styles.accountActionsHint}>Account deletion is permanent.</Text>
        <View style={styles.signOutRow}>
          <MaterialCommunityIcons name="trash-can-outline" size={18} color={theme.semanticColors.danger} />
          <Pressable
            onPress={() => {
              setDeleteAccountError(null);
              setDeleteAccountPassword("");
              setDeleteAccountOpen(true);
            }}
            style={styles.signOutButton}
          >
            <Text style={styles.deleteAccountLabel}>Delete account</Text>
          </Pressable>
        </View>
      </View>
      <DeleteAccountModal
        visible={deleteAccountOpen}
        password={deleteAccountPassword}
        error={deleteAccountError}
        submitting={deleteAccountSubmitting}
        onChangePassword={setDeleteAccountPassword}
        onClose={() => setDeleteAccountOpen(false)}
        onConfirm={() => void handleDeleteAccount()}
      />

      <AppModal animationType="slide" visible={portfolioOpen} onRequestClose={() => setPortfolioOpen(false)}>
        <ModalSurface style={styles.modalScreen}>
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleWrap}>
              <Text style={styles.modalTitle}>Talent portfolio</Text>
              <Text style={styles.modalSubtitle}>Add samples that help organizers trust and book you faster.</Text>
            </View>
            <ModalCloseButton onPress={() => setPortfolioOpen(false)} accessibilityLabel="Close portfolio editor" />
          </View>
          <ScrollView contentContainerStyle={styles.modalContent}>
            <View style={styles.entryModeRow}>
              {([
                ["upload", "Upload file"],
                ["link", "Add link"],
              ] as const).map(([mode, label]) => {
                const selected = portfolioEntryMode === mode;
                return (
                  <Pressable
                    key={mode}
                    onPress={() => setPortfolioEntryMode(mode)}
                    style={[styles.entryModeChip, selected ? styles.entryModeChipActive : undefined]}
                  >
                    <Text style={[styles.entryModeChipLabel, selected ? styles.entryModeChipLabelActive : undefined]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <TextField label="Title" value={portfolioForm.title} onChangeText={(value) => setPortfolioForm((current) => ({ ...current, title: value }))} />
            <TextField label="Description" value={portfolioForm.description} onChangeText={(value) => setPortfolioForm((current) => ({ ...current, description: value }))} multiline />
            <View style={styles.modalSelectorGroup}>
              <Text style={styles.modalSelectorLabel}>Media type</Text>
              <View style={styles.selectorRow}>
                {(["image", "audio", "video"] as const).map((mediaType) => {
                  const selected = portfolioForm.mediaType === mediaType;
                  return (
                    <Pressable
                      key={mediaType}
                      onPress={() => setPortfolioForm((current) => ({ ...current, mediaType }))}
                      style={[styles.selectorChip, selected ? styles.selectorChipActive : undefined]}
                    >
                      <Text style={[styles.selectorChipLabel, selected ? styles.selectorChipLabelActive : undefined]}>
                        {mediaType}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <View style={styles.modalSelectorGroup}>
              <Text style={styles.modalSelectorLabel}>Visibility</Text>
              <View style={styles.selectorRow}>
                {(["public", "private"] as const).map((visibility) => {
                  const selected = portfolioForm.visibility === visibility;
                  return (
                    <Pressable
                      key={visibility}
                      onPress={() => setPortfolioForm((current) => ({ ...current, visibility }))}
                      style={[styles.selectorChip, selected ? styles.selectorChipActive : undefined]}
                    >
                      <Text style={[styles.selectorChipLabel, selected ? styles.selectorChipLabelActive : undefined]}>
                        {visibility}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
            {portfolioEntryMode === "link" ? (
              <TextField
                label="Hosted media URL"
                value={portfolioForm.storageUrl}
                onChangeText={(value) => setPortfolioForm((current) => ({ ...current, storageUrl: value }))}
                helperText="Use a YouTube, cloud storage, or another hosted media link."
                keyboardType="url"
              />
            ) : null}
            <View style={styles.actionStack}>
              <PrimaryButton
                label={savingPortfolio ? "Uploading..." : portfolioEntryMode === "link" ? "Save link" : "Upload media"}
                onPress={() => {
                  if (portfolioEntryMode === "link") {
                    void handlePortfolioUrlCreate();
                    return;
                  }
                  void handlePortfolioPick(portfolioForm.mediaType === "audio" ? "document" : "image");
                }}
              />
            </View>
            {portfolioError ? <Text style={styles.error}>{portfolioError}</Text> : null}
          </ScrollView>
        </ModalSurface>
      </AppModal>
    </Screen>
  );

  async function handleDeleteAccount() {
    if (!deleteAccountPassword) {
      setDeleteAccountError("Enter your password to confirm account deletion.");
      return;
    }
    setDeleteAccountSubmitting(true);
    setDeleteAccountError(null);
    try {
      await api.deleteAccount(token, deleteAccountPassword);
      onSignOut();
    } catch (caught) {
      setDeleteAccountError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to delete this account.");
    } finally {
      setDeleteAccountSubmitting(false);
    }
  }

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSuccessMessage(null);
    try {
      await api.updateMe(token, {
        profile: {
          display_name: form.displayName,
          bio: form.bio,
          city: form.city,
          region: form.region,
        },
        ...(role === "client"
          ? {
              organizer_profile: {
                organization_name: form.organizationName,
                location: form.organizationLocation,
                description: form.organizationDescription,
              },
            }
          : {}),
      });
      if (role === "talent") {
        await api.updateTalentMe(token, {
          stage_name: form.stageName,
          years_of_experience: form.yearsOfExperience ? Number(form.yearsOfExperience) : null,
          primary_category: selectedSkillCategoryIds[0] || null,
          fixed_price_min: form.fixedPriceMin || null,
          fixed_price_max: form.fixedPriceMax || null,
          skill_category_ids: selectedSkillCategoryIds,
          profile: {
            display_name: form.displayName,
            bio: form.bio,
            city: form.city,
            region: form.region,
          },
        });
      }
      await marketplace.refresh();
      setSuccessMessage("Profile updated successfully.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to save profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSavePayoutRecipient() {
    if (!payoutForm.displayName.trim() || !payoutForm.accountNumber.trim() || !payoutForm.bankCode.trim()) {
      setError("Add the account name, account number, and Paystack provider code before saving payout details.");
      return;
    }
    setSavingPayoutRecipient(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const recipient = await api.savePayoutRecipient(token, {
        recipient_type: payoutForm.recipientType,
        display_name: payoutForm.displayName.trim(),
        account_number: payoutForm.accountNumber.trim(),
        bank_code: payoutForm.bankCode.trim(),
      });
      setPayoutRecipient(recipient);
      setPayoutForm((current) => ({ ...current, accountNumber: "" }));
      setSuccessMessage("Payout details saved securely.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to save payout details.");
    } finally {
      setSavingPayoutRecipient(false);
    }
  }

  async function handlePortfolioPick(source: "image" | "document") {
    setSavingPortfolio(true);
    setPortfolioError(null);
    try {
      if (source === "image") {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          throw new Error("Media library permission is required to upload portfolio files.");
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images", "videos"],
          quality: 0.8,
        });
        if (result.canceled || !result.assets.length) {
          setSavingPortfolio(false);
          return;
        }
        const asset = result.assets[0];
        const detectedType = asset.type === "video" ? "video" : "image";
        validatePortfolioAsset({
          type: detectedType,
          mimeType: asset.mimeType || (detectedType === "video" ? "video/mp4" : "image/jpeg"),
          fileSize: asset.fileSize ?? 0,
          limits: portfolioLimits,
        });
        const formData = new FormData();
        formData.append("media_type", detectedType);
        formData.append("title", portfolioForm.title || asset.fileName || "Portfolio sample");
        formData.append("description", portfolioForm.description);
        formData.append("visibility", portfolioForm.visibility || "public");
        await appendUploadFile(formData, "file", {
          uri: asset.uri,
          name: asset.fileName || `portfolio-${Date.now()}.${detectedType === "video" ? "mp4" : "jpg"}`,
          type: asset.mimeType || (detectedType === "video" ? "video/mp4" : "image/jpeg"),
          webFile: "file" in asset ? asset.file : undefined,
        });
        await api.createTalentMedia(token, formData);
      } else {
        const result = await DocumentPicker.getDocumentAsync({
          multiple: false,
          type: portfolioForm.mediaType === "audio" ? ["audio/*"] : portfolioForm.mediaType === "video" ? ["video/*"] : ["image/*"],
          copyToCacheDirectory: true,
        });
        if (result.canceled || !result.assets.length) {
          setSavingPortfolio(false);
          return;
        }
        const asset = result.assets[0];
        const inferredType = asset.mimeType?.startsWith("audio/")
          ? "audio"
          : asset.mimeType?.startsWith("video/")
            ? "video"
            : "image";
        const normalizedType = portfolioForm.mediaType || inferredType;
        validatePortfolioAsset({
          type: normalizedType as "image" | "audio" | "video",
          mimeType: asset.mimeType || "application/octet-stream",
          fileSize: asset.size ?? 0,
          limits: portfolioLimits,
        });
        const formData = new FormData();
        formData.append("media_type", normalizedType);
        formData.append("title", portfolioForm.title || asset.name || "Portfolio sample");
        formData.append("description", portfolioForm.description);
        formData.append("visibility", portfolioForm.visibility || "public");
        await appendUploadFile(formData, "file", {
          uri: asset.uri,
          name: asset.name || `portfolio-${Date.now()}`,
          type: asset.mimeType || "application/octet-stream",
          webFile: "file" in asset ? asset.file : undefined,
        });
        await api.createTalentMedia(token, formData);
      }

      await marketplace.refresh();
      setPortfolioForm({
        mediaType: "image",
        title: "",
        description: "",
        visibility: "public",
        storageUrl: "",
      });
      setPortfolioOpen(false);
    } catch (caught) {
      setPortfolioError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to upload portfolio media.");
    } finally {
      setSavingPortfolio(false);
    }
  }

  async function handlePortfolioUrlCreate() {
    if (!portfolioForm.storageUrl.trim()) {
      setPortfolioError("Add a hosted media URL or choose a file to upload.");
      return;
    }
    try {
      const parsed = new URL(portfolioForm.storageUrl.trim());
      if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("Hosted media URL must start with http or https.");
      }
    } catch (caught) {
      setPortfolioError(caught instanceof Error ? caught.message : "Enter a valid hosted media URL.");
      return;
    }
    setSavingPortfolio(true);
    setPortfolioError(null);
    try {
      await api.createTalentMediaLink(token, {
        media_type: portfolioForm.mediaType as "image" | "audio" | "video",
        title: portfolioForm.title || "Hosted portfolio sample",
        description: portfolioForm.description,
        visibility: (portfolioForm.visibility || "public") as "public" | "private",
        storage_url: portfolioForm.storageUrl.trim(),
      });
      await marketplace.refresh();
      setSuccessMessage("Portfolio link added.");
      setPortfolioForm({
        mediaType: "image",
        title: "",
        description: "",
        visibility: "public",
        storageUrl: "",
      });
      setPortfolioOpen(false);
    } catch (caught) {
      setPortfolioError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to save portfolio item.");
    } finally {
      setSavingPortfolio(false);
    }
  }

  async function handleDeletePortfolio(mediaId: string) {
    setSavingPortfolio(true);
    setPortfolioError(null);
    try {
      await api.deleteTalentMedia(token, mediaId);
      await marketplace.refresh();
    } catch (caught) {
      setPortfolioError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to delete portfolio item.");
    } finally {
      setSavingPortfolio(false);
    }
  }

  async function handleProfilePhotoPick() {
    setSavingProfilePhoto(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        throw new Error("Media library permission is required to upload a profile photo.");
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
        allowsEditing: true,
        aspect: [1, 1],
      });

      if (result.canceled || !result.assets.length) {
        setSavingProfilePhoto(false);
        return;
      }

      const asset = result.assets[0];
      setPendingProfilePhoto(asset);
      setLocalProfilePhotoUri(asset.uri);
      setSuccessMessage("Image cropped. Tap Save image to update your profile.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to choose profile photo.");
    } finally {
      setSavingProfilePhoto(false);
    }
  }

  async function handleSaveProfilePhoto() {
    if (!pendingProfilePhoto) {
      await handleProfilePhotoPick();
      return;
    }

    setSavingProfilePhoto(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const asset = pendingProfilePhoto;
      validatePortfolioAsset({
        type: "image",
        mimeType: asset.mimeType || "image/jpeg",
        fileSize: asset.fileSize ?? 0,
        limits: portfolioLimits,
      });

      const formData = new FormData();
      await appendUploadFile(formData, "profile_image", {
        uri: asset.uri,
        name: asset.fileName || `profile-${Date.now()}.jpg`,
        type: asset.mimeType || "image/jpeg",
        webFile: "file" in asset ? asset.file : undefined,
      });

      const uploadedProfile = await api.uploadProfilePhoto(token, formData);
      setLocalProfilePhotoUri(uploadedProfile.profile_image_url || asset.uri);
      setPendingProfilePhoto(null);
      await marketplace.refresh();
      setSuccessMessage("Profile photo updated.");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : caught instanceof Error ? caught.message : "Unable to save profile photo.");
    } finally {
      setSavingProfilePhoto(false);
    }
  }
}

function validatePortfolioAsset({
  type,
  mimeType,
  fileSize,
  limits,
}: {
  type: "image" | "audio" | "video";
  mimeType: string;
  fileSize: number;
  limits: { image: number; audio: number; video: number };
}) {
  const allowedTypes = {
    image: ["image/jpeg", "image/png", "image/webp"],
    audio: ["audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/mp4"],
    video: ["video/mp4", "video/quicktime", "video/webm"],
  };

  if (fileSize > limits[type]) {
    throw new Error(
      `${type.charAt(0).toUpperCase() + type.slice(1)} files must be ${Math.round(limits[type] / (1024 * 1024))}MB or smaller.`,
    );
  }

  if (mimeType && !allowedTypes[type].includes(mimeType)) {
    throw new Error(`Unsupported ${type} format selected for upload.`);
  }
}

function PortfolioMediaDetailScreen({
  media,
  saving,
  onBack,
  onDelete,
}: {
  media: TalentMediaItem;
  saving: boolean;
  onBack: () => void;
  onDelete: (mediaId: string) => void;
}) {
  const hostedLink = isHostedLinkItem(media);

  return (
    <Screen>
      <View style={styles.mediaDetailScreen}>
        <View style={styles.mediaDetailHeader}>
          <Pressable onPress={onBack} style={styles.mediaDetailBackButton} accessibilityRole="button" accessibilityLabel="Back to portfolio">
            <MaterialCommunityIcons name="arrow-left" size={21} color={theme.semanticColors.textPrimary} />
            <Text style={styles.mediaDetailBackLabel}>Back to portfolio</Text>
          </Pressable>
          <Text style={styles.mediaDetailSubtitle}>Portfolio preview</Text>
        </View>
        <Text style={styles.mediaDetailTitle}>{media.title || "Portfolio sample"}</Text>
        {hostedLink ? (
          <View style={styles.mediaLinkDetailCard}>
            <View style={styles.mediaLinkHero}>
              <MaterialCommunityIcons name="link-variant" size={42} color={theme.semanticColors.textOnDark} />
              <Text style={styles.mediaLinkHeroLabel}>Hosted media link</Text>
            </View>
            <Text style={styles.mediaLinkUrl} selectable>
              {media.storage_url}
            </Text>
            <PrimaryButton
              label="Open link"
              onPress={() => {
                void Linking.openURL(media.storage_url);
              }}
            />
          </View>
        ) : (
          <View style={styles.mediaPreviewFrame}>
            {media.media_type === "image" && (media.thumbnail_url || media.file_url || media.storage_url) ? (
              <Image
                source={{ uri: media.thumbnail_url || media.file_url || media.storage_url }}
                style={styles.mediaPreviewImage}
                resizeMode="cover"
              />
            ) : (
              <View style={[styles.mediaPreviewFallback, media.media_type === "video" ? styles.mediaPreviewVideo : styles.mediaPreviewAudio]}>
                <MaterialCommunityIcons
                  name={media.media_type === "video" ? "play-circle-outline" : "waveform"}
                  size={54}
                  color={theme.semanticColors.textOnDark}
                />
                <Text style={styles.mediaPreviewFallbackLabel}>{media.media_type === "video" ? "Video sample" : "Audio sample"}</Text>
              </View>
            )}
          </View>
        )}
        <View style={styles.mediaInfoCard}>
          <View style={styles.mediaInfoHeader}>
            <View style={styles.mediaTypePill}>
              <Text style={styles.mediaTypePillLabel}>{hostedLink ? "Link" : formatPortfolioType(media.media_type)}</Text>
            </View>
            <Text style={styles.mediaProcessingLabel}>{formatPortfolioStatus(media.processing_status)}</Text>
          </View>
          <Text style={styles.mediaInfoDescription}>
            {media.description || "No description added yet. You can still use this sample to show your range."}
          </Text>
          <View style={styles.mediaMetaStack}>
            <Text style={styles.mediaMetaLine}>Visibility: {media.visibility}</Text>
            <Text style={styles.mediaMetaLine}>Uploaded: {formatPortfolioDate(media.created_at)}</Text>
            {hostedLink ? <Text style={styles.mediaMetaLine}>Source: Hosted URL</Text> : null}
            {media.file_size_bytes ? <Text style={styles.mediaMetaLine}>Size: {formatFileSize(media.file_size_bytes)}</Text> : null}
          </View>
          <SecondaryButton
            label={saving ? "Working..." : hostedLink ? "Delete link" : "Delete media"}
            onPress={() => onDelete(media.id)}
          />
        </View>
      </View>
    </Screen>
  );
}

function formatPortfolioType(value: "image" | "audio" | "video") {
  switch (value) {
    case "image":
      return "Photo";
    case "video":
      return "Video";
    case "audio":
      return "Audio";
    default:
      return value;
  }
}

function formatPortfolioStatus(value: "pending" | "ready" | "failed") {
  switch (value) {
    case "ready":
      return "Ready to share";
    case "pending":
      return "Processing";
    case "failed":
      return "Needs attention";
    default:
      return value;
  }
}

function formatPortfolioDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

function formatFileSize(value: number) {
  if (value < 1024 * 1024) {
    return `${Math.max(1, Math.round(value / 1024))} KB`;
  }
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function isHostedLinkItem(item: {
  storage_url: string;
  file_url: string;
  file_size_bytes: number | null;
  mime_type: string;
}) {
  return Boolean(item.storage_url) && item.storage_url !== item.file_url;
}

function getInitials(value: string) {
  return value
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

async function appendUploadFile(
  formData: FormData,
  field: string,
  file: { uri: string; name: string; type: string; webFile?: File | null },
) {
  if (Platform.OS === "web" && file.webFile) {
    formData.append(field, file.webFile, file.name);
    return;
  }

  try {
    const response = await fetch(file.uri);
    const blob = await response.blob();
    formData.append(field, blob, file.name);
  } catch {
    formData.append(field, {
      uri: file.uri,
      name: file.name,
      type: file.type,
    } as never);
  }
}

function DeleteAccountModal({
  visible,
  password,
  error,
  submitting,
  onChangePassword,
  onClose,
  onConfirm,
}: {
  visible: boolean;
  password: string;
  error: string | null;
  submitting: boolean;
  onChangePassword: (value: string) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <AppModal transparent animationType="fade" visible={visible} onRequestClose={onClose}>
      <ModalSurface style={deleteAccountStyles.overlay}>
        <View style={deleteAccountStyles.card}>
          <View style={deleteAccountStyles.header}>
            <MaterialCommunityIcons name="alert-circle-outline" size={22} color={theme.semanticColors.danger} />
            <Text style={deleteAccountStyles.title}>Delete your account</Text>
          </View>
          <Text style={deleteAccountStyles.body}>
            This permanently deactivates your account and removes your personal details. Booking and payment
            history is kept for legal and accounting records, but your profile, portfolio, and messages will no
            longer be accessible. This cannot be undone.
          </Text>
          <TextField
            label="Confirm your password"
            value={password}
            onChangeText={onChangePassword}
            secureTextEntry
            placeholder="Enter your password"
          />
          {error ? <Text style={deleteAccountStyles.error}>{error}</Text> : null}
          <View style={deleteAccountStyles.actions}>
            <View style={deleteAccountStyles.actionItem}>
              <SecondaryButton label="Cancel" onPress={onClose} />
            </View>
            <View style={deleteAccountStyles.actionItem}>
              <SecondaryButton
                label={submitting ? "Deleting..." : "Delete account"}
                destructive
                onPress={() => {
                  if (!submitting) onConfirm();
                }}
              />
            </View>
          </View>
        </View>
      </ModalSurface>
    </AppModal>
  );
}

const deleteAccountStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: "center",
    padding: theme.layout.screenPadding,
    backgroundColor: theme.semanticColors.overlay,
  },
  card: {
    gap: theme.spacing[3],
    padding: theme.spacing[5],
    borderRadius: theme.radius.xl,
    backgroundColor: theme.semanticColors.surface,
    ...theme.shadows.floating,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  title: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.xl,
    color: theme.semanticColors.textPrimary,
  },
  body: {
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
  actions: {
    flexDirection: "row",
    gap: theme.spacing[3],
  },
  actionItem: {
    flex: 1,
  },
});

const styles = StyleSheet.create({
  accountActions: {
    gap: theme.spacing[2],
    marginTop: theme.spacing[4],
    paddingTop: theme.spacing[4],
    borderTopWidth: 1,
    borderTopColor: theme.semanticColors.borderSoft,
  },
  walletLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[3],
    marginTop: theme.spacing[2],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  walletLinkIcon: {
    width: 40,
    height: 40,
    borderRadius: theme.radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.semanticColors.infoSoft,
  },
  walletLinkCopy: { flex: 1, gap: 2 },
  walletLinkTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  walletLinkBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.xs,
    color: theme.semanticColors.textMuted,
  },
  signOutCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[3],
    marginTop: theme.spacing[2],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.colors.ember[300],
  },
  signOutCardIcon: {
    width: 40,
    height: 40,
    borderRadius: theme.radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.semanticColors.dangerSoft,
  },
  signOutCardTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.colors.ember[600],
  },
  profileCategoryList: {
    gap: theme.spacing[2],
    marginTop: theme.spacing[2],
  },
  profileCategoryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[3],
    padding: theme.spacing[3],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  profileCategoryRowActive: {
    borderColor: theme.semanticColors.primary,
    backgroundColor: theme.semanticColors.infoSoft,
  },
  profileCategoryIcon: {
    width: 38,
    height: 38,
    borderRadius: theme.radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.stone[50],
  },
  profileCategoryCopy: { flex: 1, gap: 2 },
  profileCategoryTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  profileCategoryBody: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.xs,
    color: theme.semanticColors.textMuted,
  },
  profileDetailHeader: {
    gap: theme.spacing[3],
    marginTop: theme.spacing[3],
    paddingBottom: theme.spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: theme.semanticColors.borderSoft,
  },
  profileBackButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  profileBackLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.primary,
  },
  profileDetailTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size.xl,
    color: theme.semanticColors.textPrimary,
  },
  accountActionsLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  accountActionsHint: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
  },
  signOutRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  signOutButton: {
    paddingVertical: theme.spacing[1],
  },
  signOutLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.colors.ember[600],
  },
  deleteAccountLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.danger,
  },
  header: {
    gap: theme.spacing[2],
  },
  profileHeroRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[4],
    marginBottom: theme.spacing[2],
  },
  avatarPressable: {
    width: 80,
    height: 80,
    borderRadius: theme.radius.xl,
    overflow: "hidden",
    backgroundColor: theme.colors.brand[900],
    position: "relative",
  },
  avatarImage: {
    width: "100%",
    height: "100%",
  },
  avatarFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.brand[900],
  },
  avatarFallbackLabel: {
    fontFamily: theme.typography.fontFamily.display,
    fontSize: theme.typography.size["2xl"],
    color: theme.semanticColors.textOnDark,
  },
  avatarCameraBadge: {
    position: "absolute",
    right: theme.spacing[2],
    bottom: theme.spacing[2],
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.semanticColors.primary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: theme.semanticColors.surface,
  },
  avatarMeta: {
    flex: 1,
    gap: theme.spacing[2],
  },
  avatarLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  avatarAction: {
    alignSelf: "flex-start",
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  avatarActionLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  eyebrow: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  title: {
    fontFamily: theme.typography.fontFamily.display,
    fontSize: theme.typography.size["3xl"],
    lineHeight: theme.typography.lineHeight["3xl"],
    color: theme.semanticColors.textPrimary,
  },
  body: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  segmentedControl: {
    flexDirection: "row",
    gap: theme.spacing[2],
    paddingTop: theme.spacing[4],
  },
  segmentButton: {
    flex: 1,
    borderRadius: theme.radius.pill,
    paddingVertical: theme.spacing[3],
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.stone[100],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  segmentButtonActive: {
    backgroundColor: theme.semanticColors.primary,
    borderColor: theme.semanticColors.primary,
  },
  segmentLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  segmentLabelActive: {
    color: theme.semanticColors.textOnDark,
  },
  form: {
    gap: theme.spacing[4],
    paddingTop: theme.spacing[5],
    paddingBottom: theme.spacing[8],
  },
  portfolioSection: {
    gap: theme.spacing[4],
    marginTop: theme.spacing[2],
  },
  portfolioHero: {
    borderRadius: theme.radius.lg,
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    padding: theme.spacing[4],
    gap: theme.spacing[3],
  },
  portfolioHeroHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: theme.spacing[3],
  },
  portfolioHeroBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.semanticColors.warningSoft,
  },
  portfolioHeroBadgeLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textPrimary,
  },
  addPortfolioButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[4],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.semanticColors.primary,
  },
  addPortfolioButtonLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textOnDark,
  },
  portfolioHeroTitle: {
    fontFamily: theme.typography.fontFamily.display,
    fontSize: theme.typography.size["2xl"],
    lineHeight: theme.typography.lineHeight["2xl"],
    color: theme.semanticColors.textPrimary,
  },
  portfolioIntro: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  portfolioStatsRow: {
    flexDirection: "row",
    gap: theme.spacing[2],
    flexWrap: "wrap",
  },
  portfolioStatCard: {
    minWidth: 72,
    flexGrow: 1,
    borderRadius: 0,
    paddingVertical: theme.spacing[2],
    paddingHorizontal: theme.spacing[3],
    borderLeftWidth: 1,
    borderLeftColor: theme.semanticColors.borderSoft,
    gap: theme.spacing[1],
  },
  portfolioStatValue: {
    fontFamily: theme.typography.fontFamily.display,
    fontSize: theme.typography.size.xl,
    color: theme.semanticColors.primary,
  },
  portfolioStatLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
  },
  categorySection: {
    gap: theme.spacing[3],
  },
  payoutSection: {
    gap: theme.spacing[3],
    padding: theme.spacing[4],
    borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.stone[50],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  categoryIntro: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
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
  portfolioFilterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  portfolioFilterChip: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  portfolioFilterChipActive: {
    backgroundColor: theme.semanticColors.primary,
    borderColor: theme.semanticColors.primary,
  },
  portfolioFilterChipLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  portfolioFilterChipLabelActive: {
    color: theme.semanticColors.textOnDark,
  },
  portfolioGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: theme.spacing[2],
  },
  portfolioTile: {
    borderRadius: theme.radius.lg,
    overflow: "hidden",
    backgroundColor: theme.colors.ink[900],
    justifyContent: "flex-end",
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  portfolioTileImage: {
    ...StyleSheet.absoluteFill,
    width: "100%",
    height: "100%",
  },
  portfolioTileFallback: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  portfolioTileLinkCard: {
    flex: 1,
    backgroundColor: theme.colors.ink[800],
    padding: theme.spacing[3],
    justifyContent: "space-between",
  },
  portfolioLinkIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.semanticColors.borderOnDark,
  },
  portfolioLinkLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textOnDark,
  },
  portfolioLinkUrl: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.xs,
    lineHeight: theme.typography.lineHeight.xs,
    color: theme.semanticColors.textOnDarkMuted,
  },
  portfolioTileVideo: {
    backgroundColor: theme.colors.ink[900],
  },
  portfolioTileAudio: {
    backgroundColor: theme.colors.teal[600],
  },
  portfolioTileOverlay: {
    gap: theme.spacing[2],
    padding: theme.spacing[3],
    backgroundColor: theme.semanticColors.overlay,
  },
  portfolioTypeBadge: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[1],
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[2],
    paddingVertical: 5,
    backgroundColor: theme.semanticColors.borderOnDark,
  },
  portfolioTypeBadgeLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textOnDark,
  },
  portfolioTileTitle: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textOnDark,
  },
  portfolioEmptyState: {
    width: "100%",
    borderRadius: theme.radius.xl,
    paddingVertical: theme.spacing[6],
    paddingHorizontal: theme.spacing[4],
    backgroundColor: theme.semanticColors.surface,
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
    alignItems: "center",
    gap: theme.spacing[3],
  },
  portfolioEmpty: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textMuted,
    textAlign: "center",
  },
  actionStack: {
    gap: theme.spacing[3],
  },
  modalSelectorGroup: {
    gap: theme.spacing[2],
  },
  modalSelectorLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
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
    textTransform: "capitalize",
  },
  selectorChipLabelActive: {
    color: theme.semanticColors.textOnDark,
  },
  error: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.danger,
  },
  success: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.success,
  },
  modalScreen: {
    flex: 1,
    backgroundColor: theme.semanticColors.background,
    padding: theme.layout.screenPadding,
    gap: theme.spacing[4],
  },
  mediaModalScreen: {
    flex: 1,
    backgroundColor: theme.colors.ink[900],
    padding: theme.layout.screenPadding,
    gap: theme.spacing[4],
  },
  mediaDetailScreen: {
    gap: theme.spacing[4],
    paddingBottom: theme.spacing[6],
  },
  mediaDetailHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
    paddingBottom: theme.spacing[3],
    borderBottomWidth: 1,
    borderBottomColor: theme.semanticColors.borderSoft,
  },
  mediaDetailBackButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing[2],
  },
  mediaDetailBackLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.primary,
  },
  mediaDetailSubtitle: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.xs,
    color: theme.semanticColors.textMuted,
  },
  mediaDetailTitle: {
    fontFamily: theme.typography.fontFamily.displayMedium,
    fontSize: theme.typography.size["2xl"],
    lineHeight: theme.typography.lineHeight["2xl"],
    color: theme.semanticColors.textPrimary,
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
  modalTitleWrap: {
    flex: 1,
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
  mediaModalTitle: {
    color: theme.semanticColors.textOnDark,
  },
  mediaModalSubtitle: {
    color: theme.semanticColors.textOnDarkMuted,
  },
  modalContent: {
    gap: theme.spacing[4],
    paddingBottom: theme.spacing[6],
  },
  entryModeRow: {
    flexDirection: "row",
    gap: theme.spacing[2],
  },
  entryModeChip: {
    flex: 1,
    borderRadius: theme.radius.pill,
    paddingVertical: theme.spacing[3],
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.stone[100],
    borderWidth: 1,
    borderColor: theme.semanticColors.borderSoft,
  },
  entryModeChipActive: {
    backgroundColor: theme.semanticColors.primary,
    borderColor: theme.semanticColors.primary,
  },
  entryModeChipLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  entryModeChipLabelActive: {
    color: theme.semanticColors.textOnDark,
  },
  mediaModalContent: {
    gap: theme.spacing[4],
    paddingBottom: theme.spacing[8],
  },
  mediaPreviewFrame: {
    borderRadius: theme.radius.xl,
    overflow: "hidden",
    backgroundColor: theme.colors.ink[800],
    minHeight: 420,
  },
  mediaPreviewImage: {
    width: "100%",
    height: 420,
  },
  mediaPreviewFallback: {
    minHeight: 420,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing[3],
  },
  mediaPreviewVideo: {
    backgroundColor: theme.colors.ink[800],
  },
  mediaPreviewAudio: {
    backgroundColor: theme.colors.teal[600],
  },
  mediaPreviewFallbackLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.md,
    color: theme.semanticColors.textOnDark,
  },
  mediaLinkDetailCard: {
    borderRadius: theme.radius.xl,
    padding: theme.spacing[5],
    backgroundColor: theme.colors.ink[800],
    gap: theme.spacing[4],
  },
  mediaLinkHero: {
    alignItems: "center",
    gap: theme.spacing[2],
    paddingVertical: theme.spacing[6],
  },
  mediaLinkHeroLabel: {
    fontFamily: theme.typography.fontFamily.display,
    fontSize: theme.typography.size.xl,
    color: theme.semanticColors.textOnDark,
  },
  mediaLinkUrl: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textOnDarkMuted,
  },
  mediaInfoCard: {
    borderRadius: theme.radius.xl,
    padding: theme.spacing[5],
    backgroundColor: theme.semanticColors.surface,
    gap: theme.spacing[4],
  },
  mediaInfoHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing[3],
  },
  mediaTypePill: {
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing[3],
    paddingVertical: theme.spacing[2],
    backgroundColor: theme.semanticColors.accentSoft,
  },
  mediaTypePillLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.colors.gold[600],
  },
  mediaProcessingLabel: {
    fontFamily: theme.typography.fontFamily.bodySemibold,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textSecondary,
  },
  mediaInfoTitle: {
    fontFamily: theme.typography.fontFamily.display,
    fontSize: theme.typography.size.xl,
    lineHeight: theme.typography.lineHeight.xl,
    color: theme.semanticColors.textPrimary,
  },
  mediaInfoDescription: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: theme.typography.size.sm,
    lineHeight: theme.typography.lineHeight.sm,
    color: theme.semanticColors.textSecondary,
  },
  mediaMetaStack: {
    gap: theme.spacing[2],
  },
  mediaMetaLine: {
    fontFamily: theme.typography.fontFamily.bodyMedium,
    fontSize: theme.typography.size.sm,
    color: theme.semanticColors.textMuted,
  },
});
