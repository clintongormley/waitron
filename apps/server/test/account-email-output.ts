export const ACCOUNT_EMAIL_OUTPUTS = [
  {
    purpose: "invitation",
    locale: "en-GB",
    message: {
      to: "ann@example.test",
      subject: "Set up your Waitron account",
      text: 'Hello Ann O\'Brien <&> "Lewis",\nTemporary password: 123456\nExpires: 9 Sep 2026 12:00 UTC\nEnter it in Password at https://dashboard.example.test.\nEnter these six digits on your till.\nIf you did not expect this email, you can ignore it.\nPrivacy notice\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: '<p>Hello Ann O&#39;Brien &lt;&amp;&gt; &quot;Lewis&quot;,</p>\n<p>Temporary password: 123456</p>\n<p>Expires: 9 Sep 2026 12:00 UTC</p>\n<p>Enter it in Password at https://dashboard.example.test.</p>\n<p>Enter these six digits on your till.</p>\n<p>If you did not expect this email, you can ignore it.</p>\n<p><a href="https://restaurant.example/privacy?lang=&#39;en&#39;&amp;quote=&quot;x&quot;">Privacy notice</a></p>',
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "password_reset",
    locale: "en-GB",
    message: {
      to: "ann@example.test",
      subject: "Reset your Waitron password",
      text: 'Ann O\'Brien <&> "Lewis"\n\nReset your Waitron password\nTemporary password: 123456\nExpires: 8 Sep 2026 12:10 UTC\nEnter it in Password at https://dashboard.example.test.\nPrivacy notice\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: '<p>Ann O&#39;Brien &lt;&amp;&gt; &quot;Lewis&quot;</p>\n<p>Reset your Waitron password</p>\n<p>Temporary password: 123456</p>\n<p>Expires: 8 Sep 2026 12:10 UTC</p>\n<p>Enter it in Password at https://dashboard.example.test.</p>\n<p><a href="https://restaurant.example/privacy?lang=&#39;en&#39;&amp;quote=&quot;x&quot;">Privacy notice</a></p>',
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "email_change",
    locale: "en-GB",
    message: {
      to: "ann@example.test",
      subject: "Confirm your new Waitron email",
      text: "Hello Ann O'Brien <&> \"Lewis\",\n\nUse this link to confirm your new email address:\nhttps://dashboard.example.test/account?token=fixture&next='profile'\n\nEnter 123456 in your Waitron profile. This code expires at 8 Sep 2026 12:10 UTC.\n\nThis single-use link expires at 8 Sep 2026 12:30 UTC.\nIf you did not expect this email, you can ignore it.\nPrivacy notice\nhttps://restaurant.example/privacy?lang='en'&quote=\"x\"",
      html: '<p>Hello Ann O&#39;Brien &lt;&amp;&gt; &quot;Lewis&quot;,</p>\n<p><a href="https://dashboard.example.test/account?token=fixture&amp;next=&#39;profile&#39;">Open your Waitron profile</a></p>\n<p>Enter 123456 in your Waitron profile. This code expires at 8 Sep 2026 12:10 UTC.</p>\n<p>This single-use link expires at 8 Sep 2026 12:30 UTC.</p>\n<p>If you did not expect this email, you can ignore it.</p>\n<p><a href="https://restaurant.example/privacy?lang=&#39;en&#39;&amp;quote=&quot;x&quot;">Privacy notice</a></p>',
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "invitation",
    locale: "es-ES",
    message: {
      to: "ann@example.test",
      subject: "Configura tu cuenta de Waitron",
      text: 'Hola Ann O\'Brien <&> "Lewis",\nContraseña temporal: 123456\nCaduca: 9 sep 2026 12:00 UTC\nIntrodúcela en el campo Contraseña en https://dashboard.example.test.\nIntroduce estos seis dígitos en tu caja.\nSi no esperabas este correo, puedes ignorarlo.\nAviso de privacidad\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: '<p>Hola Ann O&#39;Brien &lt;&amp;&gt; &quot;Lewis&quot;,</p>\n<p>Contraseña temporal: 123456</p>\n<p>Caduca: 9 sep 2026 12:00 UTC</p>\n<p>Introdúcela en el campo Contraseña en https://dashboard.example.test.</p>\n<p>Introduce estos seis dígitos en tu caja.</p>\n<p>Si no esperabas este correo, puedes ignorarlo.</p>\n<p><a href="https://restaurant.example/privacy?lang=&#39;en&#39;&amp;quote=&quot;x&quot;">Aviso de privacidad</a></p>',
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "password_reset",
    locale: "es-ES",
    message: {
      to: "ann@example.test",
      subject: "Restablece tu contraseña de Waitron",
      text: 'Ann O\'Brien <&> "Lewis"\n\nRestablece tu contraseña de Waitron\nContraseña temporal: 123456\nCaduca: 8 sep 2026 12:10 UTC\nIntrodúcela en el campo Contraseña en https://dashboard.example.test.\nAviso de privacidad\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: '<p>Ann O&#39;Brien &lt;&amp;&gt; &quot;Lewis&quot;</p>\n<p>Restablece tu contraseña de Waitron</p>\n<p>Contraseña temporal: 123456</p>\n<p>Caduca: 8 sep 2026 12:10 UTC</p>\n<p>Introdúcela en el campo Contraseña en https://dashboard.example.test.</p>\n<p><a href="https://restaurant.example/privacy?lang=&#39;en&#39;&amp;quote=&quot;x&quot;">Aviso de privacidad</a></p>',
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "email_change",
    locale: "es-ES",
    message: {
      to: "ann@example.test",
      subject: "Confirma tu nuevo correo de Waitron",
      text: "Hola Ann O'Brien <&> \"Lewis\",\n\nUsa este enlace para confirmar tu nueva dirección de correo:\nhttps://dashboard.example.test/account?token=fixture&next='profile'\n\nIntroduce 123456 en tu perfil de Waitron. Este código caduca el 8 sep 2026 12:10 UTC.\n\nEste enlace de un solo uso caduca el 8 sep 2026 12:30 UTC.\nSi no esperabas este correo, puedes ignorarlo.\nAviso de privacidad\nhttps://restaurant.example/privacy?lang='en'&quote=\"x\"",
      html: '<p>Hola Ann O&#39;Brien &lt;&amp;&gt; &quot;Lewis&quot;,</p>\n<p><a href="https://dashboard.example.test/account?token=fixture&amp;next=&#39;profile&#39;">Abre tu perfil de Waitron</a></p>\n<p>Introduce 123456 en tu perfil de Waitron. Este código caduca el 8 sep 2026 12:10 UTC.</p>\n<p>Este enlace de un solo uso caduca el 8 sep 2026 12:30 UTC.</p>\n<p>Si no esperabas este correo, puedes ignorarlo.</p>\n<p><a href="https://restaurant.example/privacy?lang=&#39;en&#39;&amp;quote=&quot;x&quot;">Aviso de privacidad</a></p>',
      from: "Waitron <hello@example.test>",
    },
  },
  {
    purpose: "password_reset",
    locale: "ES",
    message: {
      to: "ann@example.test",
      subject: "Reset your Waitron password",
      text: 'Ann O\'Brien <&> "Lewis"\n\nReset your Waitron password\nTemporary password: 123456\nExpires: 8 sep 2026 12:10 UTC\nEnter it in Password at https://dashboard.example.test.\nPrivacy notice\nhttps://restaurant.example/privacy?lang=\'en\'&quote="x"',
      html: '<p>Ann O&#39;Brien &lt;&amp;&gt; &quot;Lewis&quot;</p>\n<p>Reset your Waitron password</p>\n<p>Temporary password: 123456</p>\n<p>Expires: 8 sep 2026 12:10 UTC</p>\n<p>Enter it in Password at https://dashboard.example.test.</p>\n<p><a href="https://restaurant.example/privacy?lang=&#39;en&#39;&amp;quote=&quot;x&quot;">Privacy notice</a></p>',
      from: "Waitron <hello@example.test>",
    },
  },
] as const;
