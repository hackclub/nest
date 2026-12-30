<script lang="ts">
  import AlertCircleIcon from "@lucide/svelte/icons/alert-circle";
  import CheckCircle2Icon from "@lucide/svelte/icons/check-circle-2";
  import { TRPCClientError } from "@trpc/client";
  import { tick, untrack } from "svelte";
  import { getFlash } from "sveltekit-flash-message";
  import {
    type Infer,
    type SuperValidated,
    superForm,
  } from "sveltekit-superforms";
  import { zod4Client } from "sveltekit-superforms/adapters";
  import ConfirmDialog from "#lib/components/confirm-dialog.svelte";
  import PermissionSelect from "#lib/components/permission-select.svelte";
  import * as Alert from "#lib/components/ui/alert/index.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Card from "#lib/components/ui/card/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import * as Form from "#lib/components/ui/form/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Separator } from "#lib/components/ui/separator/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import * as Table from "#lib/components/ui/table/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { descriptions } from "#lib/oauth-scopes.js";
  import type { RouterOutput } from "#lib/trpc.js";
  import trpc from "#lib/trpc.js";
  import { refreshAll } from "$app/navigation";
  import { page } from "$app/state";
  import { perms } from "../api/schema";
  import CopyField from "./copy-field.svelte";
  import {
    accountScopes,
    type Credentials,
    type FormMessage,
    type FormSchema,
    formSchema,
  } from "./schema";

  type Client = RouterOutput["auth"]["oauthClients"]["list"][number];

  let {
    clients,
    form: initialForm,
  }: {
    clients: Client[];
    form: SuperValidated<Infer<FormSchema>, FormMessage>;
  } = $props();

  const flash = getFlash(page);

  // Kept until dismissed, the secret can't be retrieved again
  let credentials = $state<Credentials | null>(null);
  let confirming = $state<{
    action: "rotate" | "delete";
    client: Client;
  } | null>(null);
  let working = $state(false);
  let formCard = $state<HTMLElement | null>(null);
  let credentialsCard = $state<HTMLElement | null>(null);

  // The form is at the bottom of the page, so the secret would show up off screen
  $effect(() => {
    if (credentials)
      credentialsCard?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  const form = superForm<Infer<FormSchema>, FormMessage>(
    untrack(() => initialForm),
    {
      dataType: "json",
      validators: zod4Client(formSchema),
      onUpdated: ({ form }) => {
        if (form.valid && form.message?.credentials)
          credentials = form.message.credentials;
      },
    },
  );

  const { form: formData, enhance, message, errors, submitting } = form;

  const editing = $derived(Boolean($formData.clientId));

  const isPublic = (client: Client) =>
    client.token_endpoint_auth_method === "none";

  const edit = async (client: Client) => {
    const scopes = client.scope?.split(" ") ?? [];
    form.reset({
      data: {
        clientId: client.client_id,
        name: client.client_name ?? "",
        uri: client.client_uri ?? "",
        redirectUris: client.redirect_uris?.join("\n") ?? "",
        accountScopes: accountScopes.options.filter((scope) =>
          scopes.includes(scope),
        ),
        permissions: perms.options.filter((perm) => scopes.includes(perm)),
        public: isPublic(client),
        native: client.application_type === "native",
      },
    });
    await tick();
    formCard?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const toggleScope = (
    scope: (typeof accountScopes.options)[number],
    checked: boolean,
  ) => {
    $formData.accountScopes = accountScopes.options.filter((option) =>
      option === scope ? checked : $formData.accountScopes.includes(option),
    );
  };

  const confirm = async () => {
    if (!confirming || working) return;
    const { action, client } = confirming;
    const clientId = client.client_id;
    working = true;
    try {
      if (action === "rotate") {
        const rotated = await trpc.auth.oauthClients.rotateSecret.mutate({
          clientId,
        });
        credentials = {
          name: client.client_name ?? clientId,
          clientId,
          clientSecret: rotated.client_secret,
        };
      } else {
        await trpc.auth.oauthClients.delete.mutate({ clientId });
        if ($formData.clientId === clientId) form.reset();
        if (credentials?.clientId === clientId) credentials = null;
        await refreshAll();
      }
      $flash = {
        message:
          action === "rotate"
            ? "Client secret rotated"
            : "OAuth client has been deleted",
        type: "success",
      };
    } catch (err) {
      $flash = {
        message:
          err instanceof TRPCClientError ? err.message : "Something went wrong",
        type: "error",
      };
    } finally {
      working = false;
      confirming = null;
    }
  };
</script>

<div class="flex flex-1 flex-col gap-4">
  <h2 class="text-2xl font-bold tracking-tight">OAuth Clients</h2>
  <p class="mt-1 text-muted-foreground">
    Let your apps sign people in with their Nest account and use the API on
    their behalf.
  </p>
  <Separator class="my-4" />

  {#if credentials}
    <Card.Root bind:ref={credentialsCard} role="status">
      <Card.Header>
        <Card.Title>Credentials for {credentials.name}</Card.Title>
        <Card.Description>
          {#if credentials.clientSecret}
            Copy the secret now, it won't be shown again.
          {:else}
            This is a public client, so it has no secret.
          {/if}
        </Card.Description>
      </Card.Header>
      <Card.Content class="flex flex-col gap-2">
        <CopyField label="Client ID" value={credentials.clientId} />
        {#if credentials.clientSecret}
          <CopyField label="Client secret" value={credentials.clientSecret} />
        {/if}
      </Card.Content>
      <Card.Footer>
        <Button
          variant="outline"
          class="ms-auto"
          onclick={() => (credentials = null)}
        >
          Done
        </Button>
      </Card.Footer>
    </Card.Root>
  {/if}

  <Table.Root
    class="overflow-hidden rounded-lg border border-border bg-muted/25 shadow-sm"
  >
    <Table.Header>
      <Table.Row>
        <Table.Head>Name</Table.Head>
        <Table.Head>Client ID</Table.Head>
        <Table.Head>Redirect URIs</Table.Head>
        <Table.Head class="text-end">Actions</Table.Head>
      </Table.Row>
    </Table.Header>
    <Table.Body>
      {#each clients as client (client.client_id)}
        <Table.Row>
          <Table.Cell class="wrap-break-word whitespace-normal">
            {client.client_name}
            {#if isPublic(client)}
              <Badge variant="secondary">Public</Badge>
            {/if}
            {#if client.disabled}
              <Badge variant="destructive">Disabled by an admin</Badge>
            {/if}
          </Table.Cell>
          <Table.Cell class="font-mono text-xs break-all whitespace-normal">
            {client.client_id}
          </Table.Cell>
          <Table.Cell class="break-all whitespace-normal">
            {#each client.redirect_uris ?? [] as uri (uri)}
              <div>{uri}</div>
            {/each}
          </Table.Cell>
          <Table.Cell>
            <div class="flex flex-wrap justify-end gap-2">
              <Button variant="outline" size="sm" onclick={() => edit(client)}>
                Edit
              </Button>
              {#if !isPublic(client)}
                <Button
                  variant="outline"
                  size="sm"
                  onclick={() => (confirming = { action: "rotate", client })}
                >
                  Rotate secret
                </Button>
              {/if}
              <Button
                variant="outline"
                size="sm"
                onclick={() => (confirming = { action: "delete", client })}
              >
                Remove
              </Button>
            </div>
          </Table.Cell>
        </Table.Row>
      {:else}
        <Table.Row>
          <Table.Cell colspan={4} class="text-center text-muted-foreground">
            No OAuth clients found.
          </Table.Cell>
        </Table.Row>
      {/each}
    </Table.Body>
  </Table.Root>

  <Card.Root bind:ref={formCard} class="my-4 w-full">
    <Card.Header>
      <Card.Title>
        {editing ? "Edit OAuth client" : "New OAuth client"}
      </Card.Title>
    </Card.Header>
    <form use:enhance method="POST" class="contents">
      <Card.Content class="flex flex-col gap-4">
        {#if $errors._errors || $message}
          <Alert.Root variant={$errors._errors ? "destructive" : "default"}>
            {#if $errors._errors}
              <AlertCircleIcon />
            {:else}
              <CheckCircle2Icon />
            {/if}
            <Alert.Description>
              {#each $errors._errors ?? [] as error (error)}
                <p>{error}</p>
              {:else}
                <p>{$message?.text}</p>
              {/each}
            </Alert.Description>
          </Alert.Root>
        {/if}

        <div class="grid gap-4 md:grid-cols-2">
          <Form.Field {form} name="name">
            <Form.Control>
              {#snippet children({ props })}
                <Form.Label>Name</Form.Label>
                <Input {...props} bind:value={$formData.name} />
              {/snippet}
            </Form.Control>
            <Form.Description>
              Shown to people when they authorize your app.
            </Form.Description>
            <Form.FieldErrors />
          </Form.Field>
          <Form.Field {form} name="uri">
            <Form.Control>
              {#snippet children({ props })}
                <Form.Label>Website (optional)</Form.Label>
                <Input
                  {...props}
                  type="url"
                  placeholder="https://example.com"
                  bind:value={$formData.uri}
                />
              {/snippet}
            </Form.Control>
            <Form.FieldErrors />
          </Form.Field>
        </div>

        <Form.Field {form} name="redirectUris">
          <Form.Control>
            {#snippet children({ props })}
              <Form.Label>Redirect URIs</Form.Label>
              <Textarea
                {...props}
                placeholder="https://example.com/callback"
                bind:value={$formData.redirectUris}
              />
            {/snippet}
          </Form.Control>
          <Form.Description>
            One per line. Plain http only works with native apps.
          </Form.Description>
          <Form.FieldErrors />
        </Form.Field>

        <!-- These can't be changed once the client exists -->
        {#if !editing}
          <div class="grid gap-4 md:grid-cols-2">
            <Form.Field {form} name="public">
              <div class="flex items-start gap-2">
                <Form.Control>
                  {#snippet children({ props })}
                    <Checkbox {...props} bind:checked={$formData.public} />
                    <Form.Label>Public client</Form.Label>
                  {/snippet}
                </Form.Control>
              </div>
              <Form.Description>
                For apps that can't keep a secret, like single page or mobile
                apps.
              </Form.Description>
            </Form.Field>
            <Form.Field {form} name="native">
              <div class="flex items-start gap-2">
                <Form.Control>
                  {#snippet children({ props })}
                    <Checkbox {...props} bind:checked={$formData.native} />
                    <Form.Label>Native app</Form.Label>
                  {/snippet}
                </Form.Control>
              </div>
              <Form.Description>
                For desktop, mobile and command line apps. Allows custom URI
                schemes.
              </Form.Description>
            </Form.Field>
          </div>
        {/if}

        <Form.Fieldset {form} name="accountScopes">
          <Form.Legend>Account access</Form.Legend>
          <div
            class="grid gap-3 rounded-lg border border-border px-4 py-3 sm:grid-cols-2"
          >
            {#each accountScopes.options as scope (scope)}
              <div class="flex items-start gap-2">
                <Form.Control>
                  {#snippet children({ props })}
                    <Checkbox
                      {...props}
                      value={scope}
                      bind:checked={
                        () => $formData.accountScopes.includes(scope),
                        (checked) => toggleScope(scope, checked)
                      }
                    />
                    <Form.Label class="flex-col items-start gap-1 font-normal">
                      <span class="font-mono font-medium">{scope}</span>
                      <span class="text-muted-foreground">
                        {descriptions[scope]}
                      </span>
                    </Form.Label>
                  {/snippet}
                </Form.Control>
              </div>
            {/each}
          </div>
        </Form.Fieldset>

        <Form.Fieldset {form} name="permissions">
          <Form.Legend>API permissions</Form.Legend>
          <PermissionSelect
            bind:value={$formData.permissions}
            options={perms.options}
          />
          <Form.Description>
            The most your app can ask for. To call the API, request tokens with
            the
            <code>resource</code> parameter set to
            <code class="break-all">{page.url.origin}/api/public</code>.
          </Form.Description>
          <Form.FieldErrors />
        </Form.Fieldset>
      </Card.Content>
      <Card.Footer class="flex w-full flex-wrap justify-end gap-2">
        {#if editing}
          <Button variant="outline" onclick={() => form.reset()}>Cancel</Button>
        {/if}
        <Form.Button disabled={$submitting}>
          {#if $submitting}
            <Spinner />
          {/if}
          {editing ? "Save changes" : "Create OAuth client"}
        </Form.Button>
      </Card.Footer>
    </form>
  </Card.Root>
</div>

<ConfirmDialog
  bind:open={
    () => confirming !== null,
    (open) => {
      if (!open) confirming = null;
    }
  }
  title={confirming?.action === "rotate"
    ? "Rotate client secret?"
    : "Remove OAuth client?"}
  description={confirming?.action === "rotate"
    ? `The current secret for ${confirming.client.client_name} stops working immediately.`
    : `${confirming?.client.client_name} will no longer be able to sign people in or use the API for them.`}
  onConfirm={confirm}
/>
