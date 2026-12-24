interface GoogleSignInWindow extends Window {
  google?: {
    accounts: {
      id: {
        initialize(options: {
          client_id: string;
          nonce: string;
          login_hint?: string;
          auto_select: boolean;
          ux_mode: 'popup';
          callback(response: { credential: string }): Promise<void>;
        }): void;
        renderButton(element: HTMLElement, options: {
          type: 'standard';
          theme: 'outline';
          size: 'large';
          text: 'signin_with';
          width: number;
        }): void;
      };
    };
  };
}
