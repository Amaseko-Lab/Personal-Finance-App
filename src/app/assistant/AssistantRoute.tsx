/** The `/assistant` route entry (roadmap Stage 18). */

import type { ReactElement } from 'react';
import { useStore } from '../store/StoreProvider';
import { AssistantPage } from './AssistantPage';
import { useAssistant } from './useAssistant';

export function AssistantRoute(): ReactElement {
  const data = useAssistant(useStore());
  return <AssistantPage data={data} />;
}
