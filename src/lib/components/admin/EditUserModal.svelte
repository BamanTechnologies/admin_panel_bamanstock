<script lang="ts">
  import Icon from "$lib/components/ui/Icon/index.js";
  import { Button } from "$lib/components/ui/button/index.js";
  import { Input } from "$lib/components/ui/input/index.js";
  import { getAdminClient } from "$graphql/client";
  import UPDATE_USER from "$graphql/mutation/users/update.gql";
  import USER_CONFLICTS from "$graphql/queries/users/conflicts.gql";
  import { toast } from "svelte-sonner";

  /**
   * Edit an account's basic details. The name and phone are also kept on the account's merchant and
   * investor profiles: a database trigger copies them there, so every portal shows the same details.
   */
  type EditableUser = {
    id: string;
    first_name: string | null;
    last_name: string | null;
    phone: string | null;
    email: string | null;
    preferred_language?: string | null;
    merchant_profiles?: { id: string }[];
    investor_profiles?: { id: string }[];
  };

  let {
    isOpen = $bindable(false),
    user = null as EditableUser | null,
    onSuccess = () => {},
  } = $props();

  const LANGUAGES = [
    { value: "en", label: "English" },
    { value: "am", label: "አማርኛ" },
    { value: "om", label: "Afaan Oromoo" },
    { value: "ti", label: "ትግርኛ" },
  ];

  let firstName = $state("");
  let lastName = $state("");
  let phone = $state("");
  let email = $state("");
  let language = $state("en");
  let loading = $state(false);
  let error = $state<string | null>(null);
  let fieldErrors = $state<Record<string, string>>({});

  const linked = $derived(
    [user?.merchant_profiles?.length ? "merchant" : null, user?.investor_profiles?.length ? "investor" : null].filter(Boolean) as string[]
  );

  $effect(() => {
    if (!isOpen || !user) return;
    firstName = user.first_name ?? "";
    lastName = user.last_name ?? "";
    phone = user.phone ?? "";
    email = user.email ?? "";
    language = user.preferred_language ?? "en";
    error = null;
    fieldErrors = {};
  });

  function close() {
    if (loading) return;
    isOpen = false;
  }

  function validate() {
    const errors: Record<string, string> = {};
    if (!firstName.trim()) errors.firstName = "First name is required.";
    if (!/^\+?\d{9,13}$/.test(phone.replace(/[\s-]/g, ""))) errors.phone = "Enter a valid phone number, e.g. +251911234567.";
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = "Enter a valid email address.";
    fieldErrors = errors;
    return Object.keys(errors).length === 0;
  }

  async function submit() {
    if (!user || !validate()) return;
    const object = {
      first_name: firstName.trim(),
      last_name: lastName.trim() || null,
      phone: phone.replace(/[\s-]/g, ""),
      email: email.trim() || null,
      preferred_language: language,
    };
    loading = true;
    error = null;
    try {
      const client = getAdminClient();
      // Phone and email sign people in, so no two accounts may share them.
      const conflicts = await client.query<{ phone: { id: string }[]; email: { id: string }[] }>({
        query: USER_CONFLICTS,
        variables: { id: user.id, phone: object.phone, email: object.email ?? "" },
        fetchPolicy: "network-only",
      });
      const errors: Record<string, string> = {};
      if (conflicts.data?.phone?.length) errors.phone = "Another account already uses this phone number.";
      if (object.email && conflicts.data?.email?.length) errors.email = "Another account already uses this email.";
      if (Object.keys(errors).length) {
        fieldErrors = errors;
        return;
      }
      await client.mutate({ mutation: UPDATE_USER, variables: { id: user.id, object } });
      toast.success(linked.length ? `Account updated, along with its ${linked.join(" and ")} profile.` : "Account updated.");
      isOpen = false;
      onSuccess();
    } catch (e) {
      error = e instanceof Error ? e.message : "Failed to update the account.";
    } finally {
      loading = false;
    }
  }
</script>

{#if isOpen && user}
  <div
    class="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
    onclick={(e) => e.target === e.currentTarget && close()}
    onkeydown={(e) => e.key === "Escape" && close()}
    role="dialog"
    aria-modal="true"
    aria-labelledby="edit-user-title"
    tabindex="-1"
  >
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div
      class="bg-card rounded-lg shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto"
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
      role="document"
    >
      <div class="flex items-center justify-between p-6 border-b border-border">
        <div>
          <h2 id="edit-user-title" class="text-xl font-bold text-foreground">Edit account</h2>
          {#if linked.length}
            <p class="text-sm text-muted-foreground mt-1">Name and phone changes also update the linked {linked.join(" and ")} profile.</p>
          {/if}
        </div>
        <button type="button" class="p-1 rounded-md hover:bg-muted transition-colors disabled:opacity-30" onclick={close} disabled={loading} aria-label="Close modal">
          <Icon iconName="icon/x" size={20} class="text-foreground" />
        </button>
      </div>

      <form novalidate class="p-6 flex flex-col gap-4" onsubmit={(e) => { e.preventDefault(); submit(); }}>
        {#if error}
          <div class="p-3 rounded-md bg-destructive/10 border border-destructive/20 flex items-start gap-2">
            <Icon iconName="icon/alert-circle" size={16} class="text-destructive shrink-0 mt-0.5" />
            <p class="text-sm text-destructive break-words">{error}</p>
          </div>
        {/if}

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="flex flex-col gap-1.5">
            <label for="edit-first" class="text-sm font-medium text-foreground">First name</label>
            <Input id="edit-first" bind:value={firstName} disabled={loading} />
            {#if fieldErrors.firstName}<p class="text-xs text-destructive">{fieldErrors.firstName}</p>{/if}
          </div>
          <div class="flex flex-col gap-1.5">
            <label for="edit-last" class="text-sm font-medium text-foreground">Last name</label>
            <Input id="edit-last" bind:value={lastName} disabled={loading} />
          </div>
          <div class="flex flex-col gap-1.5">
            <label for="edit-phone" class="text-sm font-medium text-foreground">Phone</label>
            <Input id="edit-phone" type="tel" bind:value={phone} disabled={loading} />
            {#if fieldErrors.phone}<p class="text-xs text-destructive">{fieldErrors.phone}</p>{/if}
          </div>
          <div class="flex flex-col gap-1.5">
            <label for="edit-email" class="text-sm font-medium text-foreground">Email <span class="text-muted-foreground">(optional)</span></label>
            <Input id="edit-email" type="email" bind:value={email} disabled={loading} />
            {#if fieldErrors.email}<p class="text-xs text-destructive">{fieldErrors.email}</p>{/if}
          </div>
          <div class="flex flex-col gap-1.5 md:col-span-2">
            <label for="edit-language" class="text-sm font-medium text-foreground">Language</label>
            <select id="edit-language" bind:value={language} disabled={loading} class="w-full h-10 px-3 bg-background border border-border rounded-md text-sm text-foreground">
              {#each LANGUAGES as option}
                <option value={option.value}>{option.label}</option>
              {/each}
            </select>
          </div>
        </div>

        <div class="flex items-center justify-end gap-3 pt-2 border-t border-border">
          <Button variant="outline" type="button" onclick={close} disabled={loading} class="border-border text-foreground hover:bg-muted">Cancel</Button>
          <Button type="submit" disabled={loading} class="bg-[#4D8DEE] text-white hover:opacity-90">
            {loading ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </form>
    </div>
  </div>
{/if}
