<script lang="ts">
  import Icon from "$lib/components/ui/Icon/index.js";
  import ConfirmModal from "$lib/components/ui/ConfirmModal.svelte";
  import { getAdminClient } from "$graphql/client";
  import COMPANY_MERCHANTS from "$graphql/queries/merchants/by_company.gql";
  import MERCHANT_CANDIDATES from "$graphql/queries/merchants/candidates.gql";
  import BRANCH_OPTIONS from "$graphql/queries/branches/options_by_company.gql";
  import SET_MERCHANT_BRANCH from "$graphql/mutation/merchants/set_branch.gql";
  import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS, buildPageList } from "$lib/pagination";

  /**
   * The company's merchants (a merchant belongs to a company through their branch). The admin connects
   * a merchant by placing them in one of the company's branches, moves them between branches, or
   * removes them from the company (their account and history stay).
   */
  let { companyId }: { companyId: string } = $props();

  type MerchantRow = {
    id: string;
    first_name: string | null;
    last_name: string | null;
    phone_number: string | null;
    branch: string | null;
    branchByBranch?: { id: string; name: string } | null;
    user?: { id: string; is_active: boolean } | null;
  };
  type Candidate = {
    id: string;
    first_name: string | null;
    last_name: string | null;
    phone_number: string | null;
    branchByBranch?: { name: string; companyByCompany?: { name: string } | null } | null;
  };

  let merchants = $state<MerchantRow[]>([]);
  let total = $state(0);
  let page = $state(1);
  let limit = $state<number>(DEFAULT_PAGE_SIZE);
  let search = $state("");
  let searchTimer: ReturnType<typeof setTimeout>;
  let loading = $state(true);
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);

  let branchOptions = $state<{ id: string; name: string }[]>([]);

  // Connect form
  let connectOpen = $state(false);
  let candidateSearch = $state("");
  let candidates = $state<Candidate[]>([]);
  let picked = $state<Candidate | null>(null);
  let connectBranch = $state("");
  let saving = $state(false);

  // Inline branch move
  let moveId = $state<string | null>(null);
  let moveBranch = $state("");

  // Remove from company
  let removeOpen = $state(false);
  let removing = $state<MerchantRow | null>(null);
  let removeError = $state<string | null>(null);

  const totalPages = $derived(Math.max(1, Math.ceil(total / limit)));
  const name = (m: { first_name: string | null; last_name: string | null } | null) => `${m?.first_name ?? ""} ${m?.last_name ?? ""}`.trim() || "—";

  $effect(() => {
    void companyId;
    load();
    loadBranches();
  });

  async function load() {
    loading = true;
    try {
      const q = search.trim();
      const conditions: Record<string, unknown>[] = [{ branchByBranch: { company: { _eq: companyId } } }];
      if (q) {
        const like = { _ilike: `%${q}%` };
        conditions.push({ _or: [{ first_name: like }, { last_name: like }, { phone_number: like }, { branchByBranch: { name: like } }] });
      }
      const res = await getAdminClient().query<{ merchant: MerchantRow[]; total: { aggregate: { count: number } } }>({
        query: COMPANY_MERCHANTS,
        variables: { filter: { _and: conditions }, limit, offset: (page - 1) * limit },
        fetchPolicy: "network-only",
      });
      merchants = res.data?.merchant ?? [];
      total = res.data?.total?.aggregate?.count ?? 0;
    } catch (e) {
      error = e instanceof Error ? e.message : "Failed to load merchants.";
    } finally {
      loading = false;
    }
  }

  async function loadBranches() {
    try {
      const res = await getAdminClient().query<{ branches: { id: string; name: string }[] }>({
        query: BRANCH_OPTIONS,
        variables: { companyId },
        fetchPolicy: "network-only",
      });
      branchOptions = res.data?.branches ?? [];
      if (!branchOptions.some((b) => b.id === connectBranch)) connectBranch = branchOptions[0]?.id ?? "";
    } catch {
      branchOptions = [];
    }
  }

  function onSearchInput() {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      page = 1;
      load();
    }, 350);
  }

  // Merchants outside this company matching what's typed, a moment after typing stops.
  $effect(() => {
    const value = candidateSearch.trim();
    if (!connectOpen || picked || !value) {
      candidates = [];
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await getAdminClient().query<{ merchant: Candidate[] }>({
          query: MERCHANT_CANDIDATES,
          variables: { companyId, search: `%${value}%` },
          fetchPolicy: "network-only",
        });
        candidates = res.data?.merchant ?? [];
      } catch {
        candidates = [];
      }
    }, 300);
    return () => clearTimeout(timer);
  });

  async function setBranch(id: string, branch: string | null, success: string) {
    saving = true;
    error = null;
    notice = null;
    try {
      await getAdminClient().mutate({ mutation: SET_MERCHANT_BRANCH, variables: { id, branch } });
      notice = success;
      await load();
      return true;
    } catch (e) {
      error = e instanceof Error ? e.message : "Failed to update the merchant.";
      return false;
    } finally {
      saving = false;
    }
  }

  async function connect() {
    if (!picked || !connectBranch) return;
    const branchName = branchOptions.find((b) => b.id === connectBranch)?.name ?? "";
    if (await setBranch(picked.id, connectBranch, `${name(picked)} connected to ${branchName}.`)) {
      picked = null;
      candidateSearch = "";
      connectOpen = false;
    }
  }

  async function move(m: MerchantRow) {
    if (!moveBranch || moveBranch === m.branch) {
      moveId = null;
      return;
    }
    const branchName = branchOptions.find((b) => b.id === moveBranch)?.name ?? "";
    if (await setBranch(m.id, moveBranch, `${name(m)} moved to ${branchName}.`)) moveId = null;
  }

  async function confirmRemove() {
    if (!removing) return;
    removeError = null;
    const ok = await setBranch(removing.id, null, `${name(removing)} removed from the company.`);
    if (ok) {
      removeOpen = false;
      removing = null;
    } else {
      removeError = error;
    }
  }

  function goTo(p: number) {
    page = p;
    load();
  }
</script>

<div class="bg-card border border-border rounded-b-2xl shadow-sm min-h-[300px]">
  <div class="p-4 border-b border-border flex items-center justify-between flex-wrap gap-3">
    <h3 class="text-base font-bold text-foreground flex items-center gap-2">
      <Icon iconName="icon/briefcase" size={18} class="text-info" />
      Merchants
    </h3>
    <div class="relative w-64">
      <Icon iconName="icon/search" size={16} class="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
      <input
        type="text"
        placeholder="Search merchants..."
        bind:value={search}
        oninput={onSearchInput}
        class="w-full bg-muted border border-border rounded-xl py-2 pl-9 pr-4 text-sm"
      />
    </div>
    <button
      onclick={() => {
        connectOpen = !connectOpen;
        picked = null;
        candidateSearch = "";
      }}
      class="flex items-center gap-2 bg-[#4D8DEE] text-white rounded-lg px-4 py-2 text-sm font-bold shadow-sm hover:opacity-90"
    >
      <Icon iconName={connectOpen ? "icon/x" : "icon/plus"} size={16} />
      {connectOpen ? "Close" : "Connect Merchant"}
    </button>
  </div>

  {#if connectOpen}
    <div class="p-4 border-b border-border bg-muted/30 flex flex-col gap-3">
      <p class="text-sm text-muted-foreground">
        Find a merchant and choose the branch of this company they work at. A merchant belongs to one company at a time: connecting moves them out of their current one.
      </p>
      <div class="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-3 items-start">
        <div class="relative">
          {#if picked}
            <div class="flex items-center justify-between gap-3 px-3 py-2 rounded-xl border border-border bg-card">
              <div>
                <div class="text-sm font-bold text-foreground">{name(picked)}</div>
                <div class="text-xs text-muted-foreground">
                  {picked.phone_number ?? ""}
                  {#if picked.branchByBranch}
                    · now at {picked.branchByBranch.name}{picked.branchByBranch.companyByCompany ? ` (${picked.branchByBranch.companyByCompany.name})` : ""}
                  {/if}
                </div>
              </div>
              <button type="button" class="text-xs font-bold text-[#4D8DEE]" onclick={() => (picked = null)}>Change</button>
            </div>
          {:else}
            <input
              type="text"
              placeholder="Search merchant by name or phone..."
              bind:value={candidateSearch}
              class="w-full bg-card border border-border rounded-xl py-2 px-3 text-sm"
            />
            {#if candidates.length > 0}
              <div class="absolute z-10 mt-1 w-full max-h-60 overflow-y-auto rounded-xl border border-border bg-card shadow-lg">
                {#each candidates as candidate}
                  <button type="button" class="w-full text-left px-3 py-2 hover:bg-muted" onclick={() => (picked = candidate)}>
                    <div class="text-sm font-bold text-foreground">{name(candidate)}</div>
                    <div class="text-xs text-muted-foreground">
                      {candidate.phone_number ?? ""}
                      {candidate.branchByBranch ? ` · ${candidate.branchByBranch.name} (${candidate.branchByBranch.companyByCompany?.name ?? ""})` : " · no company"}
                    </div>
                  </button>
                {/each}
              </div>
            {/if}
          {/if}
        </div>
        <select bind:value={connectBranch} disabled={branchOptions.length === 0} class="w-full bg-card border border-border rounded-xl py-2 px-3 text-sm">
          {#if branchOptions.length === 0}<option value="">Add a branch to this company first</option>{/if}
          {#each branchOptions as option}
            <option value={option.id}>{option.name}</option>
          {/each}
        </select>
        <button
          onclick={connect}
          disabled={saving || !picked || !connectBranch}
          class="flex items-center justify-center gap-2 bg-[#4D8DEE] text-white rounded-lg px-4 py-2 text-sm font-bold shadow-sm hover:opacity-90 disabled:opacity-50"
        >
          <Icon iconName="icon/check" size={16} /> Connect
        </button>
      </div>
    </div>
  {/if}

  {#if error}
    <div class="m-4 p-3 rounded-md bg-destructive/10 border border-destructive/20 flex items-start gap-2">
      <Icon iconName="icon/alert-circle" size={16} class="text-destructive shrink-0 mt-0.5" />
      <p class="text-sm text-destructive">{error}</p>
    </div>
  {:else if notice}
    <p class="mx-4 mt-3 text-sm text-emerald-600">{notice}</p>
  {/if}

  <table class="w-full text-sm">
    <thead class="bg-muted/80 text-muted-foreground font-bold uppercase text-[11px] tracking-wider">
      <tr>
        <th class="px-6 py-4 text-left">Merchant</th>
        <th class="px-6 py-4 text-left">Phone</th>
        <th class="px-6 py-4 text-left">Branch</th>
        <th class="px-6 py-4 text-center">Login</th>
        <th class="px-6 py-4 text-right">Action</th>
      </tr>
    </thead>
    <tbody class="divide-y divide-slate-50">
      {#if loading && merchants.length === 0}
        {#each Array(3) as _}
          <tr class="animate-pulse">
            <td class="px-6 py-4"><div class="w-40 h-3 rounded bg-muted"></div></td>
            <td class="px-6 py-4"><div class="w-28 h-3 rounded bg-muted"></div></td>
            <td class="px-6 py-4"><div class="w-32 h-3 rounded bg-muted"></div></td>
            <td class="px-6 py-4"><div class="w-16 h-3 mx-auto rounded bg-muted"></div></td>
            <td class="px-6 py-4"><div class="w-16 h-3 ml-auto rounded bg-muted"></div></td>
          </tr>
        {/each}
      {:else if merchants.length === 0}
        <tr>
          <td colspan="5" class="px-6 py-16 text-center">
            <Icon iconName="icon/briefcase" size={24} class="text-muted-foreground inline mr-2" />
            <span class="text-muted-foreground">No merchants in this company yet.</span>
          </td>
        </tr>
      {:else}
        {#each merchants as m (m.id)}
          <tr class="hover:bg-muted/50">
            <td class="px-6 py-4 font-bold flex items-center gap-3">
              <div class="w-8 h-8 rounded-lg bg-info/10 text-info flex items-center justify-center flex-shrink-0">
                <Icon iconName="icon/user" size={16} />
              </div>
              {name(m)}
            </td>
            <td class="px-6 py-4 text-muted-foreground">{m.phone_number ?? "—"}</td>
            <td class="px-6 py-4 text-muted-foreground">
              {#if moveId === m.id}
                <div class="flex items-center gap-1">
                  <select bind:value={moveBranch} disabled={saving} class="bg-muted border border-border rounded-lg py-1.5 px-2 text-sm">
                    {#each branchOptions as option}
                      <option value={option.id}>{option.name}</option>
                    {/each}
                  </select>
                  <button title="Save" onclick={() => move(m)} disabled={saving} class="p-1.5 hover:text-emerald-600"><Icon iconName="icon/check" size={16} /></button>
                  <button title="Cancel" onclick={() => (moveId = null)} class="p-1.5 hover:text-foreground"><Icon iconName="icon/x" size={16} /></button>
                </div>
              {:else}
                <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-info/10 text-info">
                  <Icon iconName="icon/store" size={12} />
                  {m.branchByBranch?.name ?? "—"}
                </span>
              {/if}
            </td>
            <td class="px-6 py-4 text-center">
              {#if !m.user}
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600" title="This merchant has no account and can't sign in">
                  <Icon iconName="icon/alert-triangle" size={11} /> No login
                </span>
              {:else if m.user.is_active}
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600">
                  <Icon iconName="icon/check-circle" size={11} /> Active
                </span>
              {:else}
                <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-muted text-muted-foreground">
                  <Icon iconName="icon/user-minus" size={11} /> Inactive
                </span>
              {/if}
            </td>
            <td class="px-6 py-4 text-right whitespace-nowrap">
              <button
                title="Move to another branch"
                onclick={() => {
                  moveId = m.id;
                  moveBranch = m.branch ?? branchOptions[0]?.id ?? "";
                }}
                class="p-1.5 text-muted-foreground hover:text-blue-500"
              >
                <Icon iconName="icon/store" size={16} />
              </button>
              <button
                title="Remove from company"
                onclick={() => {
                  removing = m;
                  removeError = null;
                  removeOpen = true;
                }}
                class="p-1.5 text-muted-foreground hover:text-rose-500"
              >
                <Icon iconName="icon/user-minus" size={16} />
              </button>
            </td>
          </tr>
        {/each}
      {/if}
    </tbody>
  </table>

  <div class="p-4 border-t border-border flex items-center justify-between text-muted-foreground text-sm flex-wrap gap-3">
    <div class="flex items-center gap-2">
      Row Per Page
      <select
        value={limit}
        onchange={(e) => {
          limit = Number((e.currentTarget as HTMLSelectElement).value);
          page = 1;
          load();
        }}
        class="bg-muted border border-border rounded px-2 py-1 outline-none"
      >
        {#each PAGE_SIZE_OPTIONS as sizeOption}
          <option value={sizeOption}>{sizeOption}</option>
        {/each}
      </select>
      <span>{total === 0 ? "0 entries" : `Showing ${(page - 1) * limit + 1}–${Math.min(page * limit, total)} of ${total} entries`}</span>
    </div>
    {#if totalPages > 1}
      <div class="flex items-center gap-1">
        <button onclick={() => goTo(Math.max(1, page - 1))} disabled={page === 1} class="p-1 hover:text-blue-600 disabled:opacity-30" aria-label="Previous page">
          <Icon iconName="icon/chevron-left" size={16} />
        </button>
        {#each buildPageList(page, totalPages) as p}
          {#if p === "…"}
            <span class="px-1 text-xs">…</span>
          {:else}
            <button onclick={() => goTo(p)} class={`w-6 h-6 flex items-center justify-center rounded-full text-xs ${p === page ? "bg-[#4D8DEE] text-white" : "hover:bg-muted"}`}>{p}</button>
          {/if}
        {/each}
        <button onclick={() => goTo(Math.min(totalPages, page + 1))} disabled={page === totalPages} class="p-1 hover:text-blue-600 disabled:opacity-30" aria-label="Next page">
          <Icon iconName="icon/chevron-right" size={16} />
        </button>
      </div>
    {/if}
  </div>
</div>

<ConfirmModal
  bind:isOpen={removeOpen}
  title="Remove merchant"
  icon="icon/user-minus"
  message={`Remove <strong>${removing ? name(removing) : ""}</strong> from this company? They lose access to its branch, customers and stock. Their account and past records are kept.`}
  error={removeError}
  confirmText="Remove"
  loading={saving}
  onConfirm={confirmRemove}
/>
