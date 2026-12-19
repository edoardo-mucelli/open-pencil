<script setup lang="ts">
import { tv } from "tailwind-variants";
import { computed, ref } from "vue";

import { splitFolderName } from "@open-pencil/cloud/contract";
import { useMessages } from "@open-pencil/vue/i18n";

import {
  MOVE_FAILURE_MESSAGES,
  type MoveState,
} from "@/app/cloud/documents/move";
import type { FolderListing, MoveLocation } from "@/app/home/folders/picker";
import type { SaveDestination } from "@/components/save-to/types";
import AppButton from "@/components/ui/button/AppButton.vue";
import AppDialogCancel from "@/components/ui/dialog/AppDialogCancel.vue";
import AppFormDialog from "@/components/ui/dialog/AppFormDialog.vue";
import saveToTheme from "@/theme/save-to";

import MoveDocumentTree from "./MoveDocumentTree.vue";

const saveTo = tv(saveToTheme);

/**
 * Moving a Cloud document into a workspace of its server, or into a folder of one, its own
 * included: the way a file browser moves a file. It keeps its history, comments, and shares. The
 * caller reads each workspace when the tree asks, and closes the dialog once the move is done.
 */
const { name, destinations, listings, current, state } = defineProps<{
  /** The document's name. */
  name: string;
  /** The workspaces it may go to. */
  destinations: SaveDestination[];
  /** What each workspace holds, by destination key, as far as it has been read. */
  listings: Readonly<Record<string, FolderListing>>;
  /** The workspace and folder it is in now. */
  current: MoveLocation | null;
  state: MoveState;
}>();

const open = defineModel<boolean>("open", { default: false });
/** The place picked; nothing is picked until the person picks one. */
const selection = defineModel<MoveLocation | null>("selection", {
  default: null,
});
const emit = defineEmits<{ move: []; load: [key: string] }>();

const ui = saveTo();
const t = useMessages("cloud/editor");
/** The folders are what the tree shows; the heading names the document as its card does. */
const leafName = computed(() => splitFolderName(name).leaf || name);
const moving = computed(() => state.kind === "moving");
const error = computed(() =>
  state.kind === "error" ? t.value[MOVE_FAILURE_MESSAGES[state.failure]] : null,
);
/** While a new folder is being named, Escape leaves the name rather than the dialog. */
const creating = ref(false);

function keepDialogWhileNaming(event: KeyboardEvent) {
  if (creating.value) event.preventDefault();
}
</script>

<template>
  <AppFormDialog
    v-model:open="open"
    size="md"
    :heading="t.moveHeading({ name: leafName })"
    :description="t.moveDescription"
    :error="error"
    :error-heading="t.moveFailedHeading"
    @escape-key-down="keepDialogWhileNaming"
    @submit="emit('move')"
  >
    <fieldset v-if="destinations.length" :class="ui.stack()" :disabled="moving">
      <MoveDocumentTree
        v-model:selection="selection"
        v-model:creating="creating"
        :destinations="destinations"
        :listings="listings"
        :current="current"
        :disabled="moving"
        @load="emit('load', $event)"
      />
    </fieldset>
    <p v-else :class="ui.note()">{{ t.moveNoWorkspaces }}</p>
    <template #footer>
      <AppDialogCancel :disabled="moving" />
      <AppButton
        type="submit"
        color="primary"
        variant="solid"
        :loading="moving"
        :disabled="!selection"
      >
        {{ t.moveHere }}
      </AppButton>
    </template>
  </AppFormDialog>
</template>
