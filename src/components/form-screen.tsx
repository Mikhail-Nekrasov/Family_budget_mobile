import { useRouter } from 'expo-router';
import { createContext, useContext, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard } from 'react-native';

type FormContent = {
  children: ReactNode;
  onBack: () => void;
};

function createFormStore() {
  const forms = new Map<string, FormContent>();
  const listeners = new Set<() => void>();

  return {
    get: (id: string) => forms.get(id),
    set(id: string, form: FormContent | undefined) {
      if (form) forms.set(id, form);
      else if (!forms.delete(id)) return;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const FormStoreContext = createContext<ReturnType<typeof createFormStore> | null>(null);

export function FormScreenProvider({ children }: { children: ReactNode }) {
  const [store] = useState(createFormStore);
  return <FormStoreContext.Provider value={store}>{children}</FormStoreContext.Provider>;
}

export function useFormStore() {
  const store = useContext(FormStoreContext);
  if (!store) throw new Error('FormScreenProvider is missing');
  return store;
}

export function FormScreen({ visible, children, onBack }: FormContent & { visible: boolean }) {
  const store = useFormStore();
  const router = useRouter();
  const id = useId();
  const opened = useRef(false);

  // The originating screen stays mounted and supplies the current draft and callbacks.
  useLayoutEffect(() => {
    store.set(id, visible ? { children, onBack } : undefined);
  }, [store, id, visible, children, onBack]);

  useLayoutEffect(() => () => store.set(id, undefined), [store, id]);

  useLayoutEffect(() => {
    if (visible && !opened.current) {
      Keyboard.dismiss();
      router.push({ pathname: '/form/[id]', params: { id } });
    }
    opened.current = visible;
  }, [id, router, visible]);

  return null;
}
