<script lang="ts">
  import Icon from "$lib/components/ui/Icon/index.js";
  import { getAdminClient } from "$graphql/client";
  import COMPANY_TYPES from "$graphql/queries/product_types/by_company.gql";
  import INSERT_TYPE from "$graphql/mutation/product_types/insert.gql";
  import UPDATE_TYPE from "$graphql/mutation/product_types/update.gql";
  import DELETE_TYPE from "$graphql/mutation/product_types/delete.gql";

  /**
   * A company's product types. Each belongs to one of the company's merchants (any merchant of the
   * company can use it); the admin adds types, renames them, reassigns them, and deletes unused ones.
   */
  let { companyId }: { companyId: string } = $props();

  type Person = { id: string; first_name: string | null; last_name: string | null; branchByBranch?: { name: string } | null };
  type TypeRow = {
    id: string;
    name: string;
    merchant: Person | null;
    products_aggregate?: { aggregate?: { count?: number } };
    stocks_aggregate?: { aggregate?: { count?: number } };
  };

  /** These names switch on attribute fields and generated product names; they can't be renamed. */
  const BUILT_IN = ["glass", "brake_lining", "brake_pad", "break_pad", "coffee_tools"];

  let types = $state<TypeRow[]>([]);
  let merchants = $state<Person[]>([]);
  let loading = $state(true);
  let saving = $state(false);
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let newName = $state("");
  let newMerchant = $state("");
  let editingId = $state<string | null>(null);
  let editingName = $state("");
  let editingMerchant = $state("");
  let confirmDeleteId = $state<string | null>(null);

  const name = (person: Person | null) => `${person?.first_name ?? ""} ${person?.last_name ?? ""}`.trim() || "—";
  const label = (value: string) => value.replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());
  const isBuiltIn = (value: string) => BUILT_IN.includes(value.trim().toLowerCase());
  const uses = (row: TypeRow) => (row.products_aggregate?.aggregate?.count ?? 0) + (row.stocks_aggregate?.aggregate?.count ?? 0);
  const clean = (value: string) => value.trim().replace(/\s+/g, " ");
  const taken = (value: string, exceptId?: string) => types.some((row) => row.id !== exceptId && row.name.trim().toLowerCase() === value.toLowerCase());

  $effect(() => {
    void companyId;
    load();
  });

  async function load() {
    loading = true;
    try {
      const res = await getAdminClient().query({ query: COMPANY_TYPES, variables: { companyId }, fetchPolicy: "network-only" });
      const data = res.data as { product_types?: TypeRow[]; merchant?: Person[] };
      types = data?.product_types ?? [];
      merchants = data?.merchant ?? [];
      if (!merchants.some((item) => item.id === newMerchant)) newMerchant = merchants[0]?.id ?? "";
    } catch (e) {
      error = e instanceof Error ? e.message : "Failed to load product types.";
    } finally {
      loading = false;
    }
  }

  async function run(action: () => Promise<unknown>, success: string) {
    saving = true;
    error = null;
    notice = null;
    try {
      await action();
      notice = success;
      await load();
      return true;
    } catch (e) {
      const message = e instanceof Error ? e.message : "Request failed.";
      error = /foreign key|violates/i.test(message) ? "This type is used by products or stock, so it can't be deleted." : message;
      return false;
    } finally {
      saving = false;
    }
  }

  async function add() {
    const value = clean(newName);
    if (!value) return;
    if (!newMerchant) {
      error = "Add a merchant to this company first: every product type belongs to a merchant.";
      return;
    }
    if (taken(value)) {
      error = `"${value}" already exists in this company.`;
      return;
    }
    const ok = await run(
      () => getAdminClient().mutate({ mutation: INSERT_TYPE, variables: { object: { name: value, merchant_id: newMerchant } } }),
      `Product type "${value}" added.`
    );
    if (ok) newName = "";
  }

  function startEdit(row: TypeRow) {
    editingId = row.id;
    editingName = row.name;
    editingMerchant = row.merchant?.id ?? "";
    confirmDeleteId = null;
  }

  async function saveEdit(row: TypeRow) {
    const value = clean(editingName);
    if (!value) return;
    if (taken(value, row.id)) {
      error = `"${value}" already exists in this company.`;
      return;
    }
    // Built-in names stay as they are; only their merchant can change.
    const set: Record<string, string> = { merchant_id: editingMerchant };
    if (!isBuiltIn(row.name)) set.name = value;
    const ok = await run(() => getAdminClient().mutate({ mutation: UPDATE_TYPE, variables: { id: row.id, set } }), "Product type updated.");
    if (ok) editingId = null;
  }

  async function remove(row: TypeRow) {
    if (confirmDeleteId !== row.id) {
      confirmDeleteId = row.id;
      return;
    }
    const ok = await run(() => getAdminClient().mutate({ mutation: DELETE_TYPE, variables: { id: row.id } }), "Product type deleted.");
    if (ok) confirmDeleteId = null;
  }
</script>

<div class="bg-card border border-border rounded-b-2xl shadow-sm min-h-[300px]">
  <div class="p-4 border-b border-border flex flex-col gap-3">
    <h3 class="text-base font-bold text-foreground flex items-center gap-2">
      <Icon iconName="icon/tag" size={18} class="text-amber-600" />
      Product types
    </h3>
    <form
      class="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-end"
      onsubmit={(e) => {
        e.preventDefault();
        add();
      }}
    >
      <label class="flex flex-col gap-1.5">
        <span class="text-xs font-semibold text-muted-foreground uppercase">New product type</span>
        <input
          maxlength="60"
          placeholder="e.g. Cooking oil"
          bind:value={newName}
          disabled={saving}
          class="w-full bg-muted border border-border rounded-xl py-2 px-3 text-sm"
        />
      </label>
      <label class="flex flex-col gap-1.5">
        <span class="text-xs font-semibold text-muted-foreground uppercase">Assign to merchant</span>
        <select bind:value={newMerchant} disabled={saving || merchants.length === 0} class="w-full bg-muted border border-border rounded-xl py-2 px-3 text-sm">
          {#if merchants.length === 0}<option value="">No merchants in this company yet</option>{/if}
          {#each merchants as merchant}
            <option value={merchant.id}>{name(merchant)}{merchant.branchByBranch?.name ? ` · ${merchant.branchByBranch.name}` : ""}</option>
          {/each}
        </select>
      </label>
      <button
        type="submit"
        disabled={saving || !newName.trim() || !newMerchant}
        class="flex items-center justify-center gap-2 bg-[#4D8DEE] text-white rounded-lg px-4 py-2 text-sm font-bold shadow-sm hover:opacity-90 disabled:opacity-50"
      >
        <Icon iconName="icon/plus" size={16} /> Add Type
      </button>
    </form>
    {#if error}
      <div class="p-3 rounded-md bg-destructive/10 border border-destructive/20 flex items-start gap-2">
        <Icon iconName="icon/alert-circle" size={16} class="text-destructive shrink-0 mt-0.5" />
        <p class="text-sm text-destructive">{error}</p>
      </div>
    {:else if notice}
      <p class="text-sm text-emerald-600">{notice}</p>
    {/if}
  </div>

  <table class="w-full text-sm">
    <thead class="bg-muted/80 text-muted-foreground font-bold uppercase text-[11px] tracking-wider">
      <tr>
        <th class="px-6 py-4 text-left">Type</th>
        <th class="px-6 py-4 text-left">Merchant</th>
        <th class="px-6 py-4 text-center">Used by</th>
        <th class="px-6 py-4 text-right">Action</th>
      </tr>
    </thead>
    <tbody class="divide-y divide-slate-50">
      {#if loading && types.length === 0}
        {#each Array(3) as _}
          <tr class="animate-pulse">
            <td class="px-6 py-4"><div class="w-32 h-3 rounded bg-muted"></div></td>
            <td class="px-6 py-4"><div class="w-40 h-3 rounded bg-muted"></div></td>
            <td class="px-6 py-4"><div class="w-8 h-3 mx-auto rounded bg-muted"></div></td>
            <td class="px-6 py-4"><div class="w-16 h-3 ml-auto rounded bg-muted"></div></td>
          </tr>
        {/each}
      {:else if types.length === 0}
        <tr>
          <td colspan="4" class="px-6 py-16 text-center">
            <Icon iconName="icon/tag" size={24} class="text-muted-foreground inline mr-2" />
            <span class="text-muted-foreground">No product types in this company yet.</span>
          </td>
        </tr>
      {:else}
        {#each types as row (row.id)}
          <tr class="hover:bg-muted/50">
            <td class="px-6 py-4 font-bold">
              {#if editingId === row.id && !isBuiltIn(row.name)}
                <input maxlength="60" bind:value={editingName} class="w-full bg-muted border border-border rounded-lg py-1.5 px-2 text-sm font-normal" />
              {:else}
                {label(row.name)}
                {#if isBuiltIn(row.name)}<span class="ml-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">built-in</span>{/if}
              {/if}
            </td>
            <td class="px-6 py-4 text-muted-foreground">
              {#if editingId === row.id}
                <select bind:value={editingMerchant} class="w-full bg-muted border border-border rounded-lg py-1.5 px-2 text-sm">
                  {#each merchants as merchant}
                    <option value={merchant.id}>{name(merchant)}{merchant.branchByBranch?.name ? ` · ${merchant.branchByBranch.name}` : ""}</option>
                  {/each}
                </select>
              {:else}
                {name(row.merchant)}
                {#if row.merchant?.branchByBranch?.name}<span class="text-xs"> · {row.merchant.branchByBranch.name}</span>{/if}
              {/if}
            </td>
            <td class="px-6 py-4 text-center">
              <span class="px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-muted-foreground">{uses(row)}</span>
            </td>
            <td class="px-6 py-4 text-right whitespace-nowrap">
              {#if editingId === row.id}
                <button title="Save" onclick={() => saveEdit(row)} disabled={saving} class="p-1.5 text-muted-foreground hover:text-emerald-600"><Icon iconName="icon/check" size={16} /></button>
                <button title="Cancel" onclick={() => (editingId = null)} class="p-1.5 text-muted-foreground hover:text-foreground"><Icon iconName="icon/x" size={16} /></button>
              {:else}
                <button title="Edit type" onclick={() => startEdit(row)} disabled={saving} class="p-1.5 text-muted-foreground hover:text-blue-500"><Icon iconName="icon/edit" size={16} /></button>
                <button
                  title={uses(row) > 0 ? "In use: it can't be deleted" : "Delete type"}
                  onclick={() => remove(row)}
                  disabled={saving || uses(row) > 0}
                  class="p-1.5 disabled:opacity-30 {confirmDeleteId === row.id ? 'px-2 rounded-md bg-rose-500 text-white text-xs font-bold' : 'text-muted-foreground hover:text-rose-500'}"
                >
                  {#if confirmDeleteId === row.id}Delete?{:else}<Icon iconName="icon/trash" size={16} />{/if}
                </button>
              {/if}
            </td>
          </tr>
        {/each}
      {/if}
    </tbody>
  </table>
</div>
