import { listCloudChats, listCloudMessages } from './client';
import {
  appendCloudChatHistory,
  mergeCloudMessagePage,
  removeCloudChat,
  replaceCloudChatHistory,
  upsertCloudChat,
} from './client-state';
import {
  CloudHistoryController,
  type CloudHistoryControllerOptions,
  type CloudHistoryStateAdapter,
} from './history-controller';

const stateAdapter: CloudHistoryStateAdapter = {
  appendChats: appendCloudChatHistory,
  mergeMessages: mergeCloudMessagePage,
  removeChat: removeCloudChat,
  replaceChats: replaceCloudChatHistory,
  upsertChat: upsertCloudChat,
};

export function createCloudHistoryController(
  options: CloudHistoryControllerOptions = {},
): CloudHistoryController {
  return new CloudHistoryController(
    {
      listChats: listCloudChats,
      listMessages: listCloudMessages,
    },
    stateAdapter,
    options,
  );
}
