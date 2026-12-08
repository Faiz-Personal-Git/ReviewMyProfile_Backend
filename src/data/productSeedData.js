
export const products = [
  
  //nfc card
  {
    id: "business-card",
    slug: "profiletap-nfc-business-card",
    name: "Blinq NFC Business Card",
    category: "Business Cards",
    price: 599,
    originalPrice: 849,
    saving: 250,
    description: "Share your digital profile instantly with a tap or QR scan.",
    variants: [
      {
        name: "White",
        value: "white",
        images: [
          "/src/assets/images/nfc_cards/Minimal Blinq Contactless Cards.png"
        ]
      },
      {
        name: "Custom",
        value: "custom",
        images: [
          "/src/assets/images/nfc_cards/customised-business-nfc-card-white-pvc.webp"
        ]
      }
    ],
    features: [
      "NFC and QR enabled",
      "Digital profile included",
      "No subscription required",
      "Unlimited usage"
    ]
  },

  // pvc nfc card
  {
    id: "pvc-nfc-business-card",
    slug: "pvc-nfc-business-card",
    name: "Custom NFC Business Card",
    category: "Business Cards",
    price: 899,
    originalPrice: 1249,
    saving: 350,
    description: "A custom-designed NFC business card made around your brand.",
    variants: [
      {
        name: "Custom",
        value: "custom",
        images: [
          "/src/assets/images/nfc_cards/customised-business-nfc-card-white-pvc.webp"
        ]
      },
      {
        name: "White",
        value: "white",
        images: [
          "/src/assets/images/nfc_cards/Minimal Blinq Contactless Cards.png"
        ]
      }
    ],
    features: [
      "Custom printed design",
      "NFC and QR enabled",
      "Digital profile included",
      "No subscription required"
    ]
  },

  // metal card
  {
    id: "metal-business-card",
    slug: "metal-nfc-business-card",
    name: "Metal NFC Business Card — Gold",
    category: "Business Cards",
    price: 2299,
    originalPrice: 3199,
    saving: 900,
    description: "Premium metal NFC business card with a gold finish.",
    variants: [
      {
        name: "Gold",
        value: "gold",
        images: [
          "/src/assets/images/Gold Blinq Card on Concrete.png"
        ]
      },
      {
        name: "White",
        value: "white",
        images: [
          "/src/assets/images/nfc_cards/Minimal Blinq Contactless Cards.png"
        ]
      }
    ],
    features: [
      "Premium metal finish",
      "NFC and QR enabled",
      "Digital profile included",
      "Unlimited usage"
    ]
  },

  //wooden card
  {
    id: "wooden-nfc-business-card",
    slug: "wooden-nfc-business-card",
    name: "Wooden NFC Business Card",
    category: "Business Cards",
    price: 1299,
    originalPrice: 1899,
    saving: 600,
    description: "A natural wooden NFC card for a distinctive brand identity.",
    variants: [
      {
        name: "Wood",
        value: "wood",
        images: [
          "/src/assets/images/nfc_cards/Blinq Wooden NFC Business Card Mockup.png"
        ]
      }
    ],
    features: [
      "Natural wooden finish",
      "NFC and QR enabled",
      "Digital profile included"
    ]
  },

  // google review card
  {
    id: "google-review-card",
    slug: "google-review-card",
    name: "Custom Google Review Card",
    category: "Google Review",
    price: 699,
    originalPrice: 999,
    saving: 300,
    description: "Make it easier for customers to share feedback and reach your Google Review page.",
    variants: [
      {
        name: "White",
        value: "white",
        images: [
          "/src/assets/images/google_review/Blinq Review and QR Cards.png",
        ]
      }
    ],
    features: [
      "NFC and QR enabled",
      "Custom branding",
      "Direct Google Review link"
    ]
  },

  // google review standee
  {
    id: "google-review-standee",
    slug: "google-review-standee",
    name: "Custom Google Review Standee",
    category: "Google Review",
    price: 1299,
    originalPrice: 1799,
    saving: 500,
    description: "A customised review standee for your business counter.",
    variants: [
      {
        name: "White",
        value: "white",
        images: [
          "/src/assets/images/google_review/Blinq Custom Google Review Standee.png"
        ]
      }
    ],
    features: [
      "Custom branding",
      "NFC and QR enabled",
      "Countertop design"
    ]
  },

  // vehicle safety
  {
    id: "vehicle-safety",
    slug: "vehicle-safety-qr-sticker",
    name: "Vehicle Safety QR Sticker",
    category: "Vehicle Safety Tags",
    price: 549,
    originalPrice: 699,
    saving: 150,
    description: "A QR sticker that helps people contact you about your parked vehicle.",
    variants: [
      {
        name: "Yellow",
        value: "yellow",
        images: [
          "/src/assets/images/Vehicle/01.PNG",
          "/src/assets/images/Vehicle/02.PNG",
          "/src/assets/images/Vehicle/03.PNG",
          "/src/assets/images/Vehicle/04.PNG",
          "/src/assets/images/Vehicle/05.PNG",
          "/src/assets/images/Vehicle/06.PNG",
          "/src/assets/images/Vehicle/07.PNG",
          "/src/assets/images/Vehicle/08.PNG",
          "/src/assets/images/Vehicle/09.PNG",
          "/src/assets/images/Vehicle/10.PNG",
          "/src/assets/images/Vehicle/11.PNG",
          "/src/assets/images/Vehicle/12.PNG",
          "/src/assets/images/Vehicle/13.PNG"
        ]
      }
    ],
    features: [
      "QR enabled",
      "Vehicle contact profile",
      "Easy to scan"
    ]
  },

  //pet safety
  {
    id: "pet-safety-tags",
    slug: "pet-safety-tags",
    name: "QR Pet Safety Tag",
    category: "Pet Safety Tags",
    price: 899,
    originalPrice: 1249,
    saving: 350,
    description: "A smart QR tag to help identify your pet and share contact information.",
    variants: [
      {
        name: "Silver",
        value: "silver",
        images: [
          "/src/assets/images/safety_tags/pet/bruno-s-golden-morning-walk.webp"
        ]
      }
    ],
    features: [
      "QR enabled",
      "Pet identification profile",
      "Emergency contact details"
    ]
  },

  // team metal card
  {
    id: "metal-nfc-business-card-team-pack",
    slug: "metal-nfc-business-card-team-pack",
    name: "Metal NFC Business Card Team Pack (5 Cards)",
    category: "Bundles",
    price: 7999,
    originalPrice: 9495,
    saving: 1496,
    description: "Five metal NFC business cards in one order, each linked to a separate team member's live profile.",
    variants: [
      {
        name: "Black",
        value: "black",
        images: [
          "/src/assets/images/nfc_cards/black-metal-product-imageartboard-550.webp"
        ]
      }
    ],
    features: [
      "Pack of 5 metal NFC business cards",
      "One separate digital profile per card",
      "NFC and QR enabled",
      "7 years of Pro included per card",
      "One-time payment"
    ]
  },

  //google review standee combo
  {
    id: "google-review-standee-combo",
    slug: "google-review-standee-combo",
    name: "Custom Google Review Standee + Card Combo",
    category: "Google Review",
    price: 1699,
    originalPrice: 1998,
    saving: 299,
    description: "A custom Google review standee and matching review card, both designed around your brand.",
    variants: [
      {
        name: "White",
        value: "white",
        images: [
          "/src/assets/images/google_review/2_blinq_logo_replaced.gif"
        ]
      }
    ],
    features: [
      "One Google review standee and one matching card",
      "Custom branding on both pieces",
      "NFC and QR enabled on both",
      "Direct Google Review link",
      "One-time payment"
    ]
  },

  // travel
  {
    id: "travel-safety-tags",
    slug: "travel-safety-tags",
    name: "Travel Safety Kit",
    category: "Travel Safety Tags",
    price: 899,
    originalPrice: 1249,
    saving: 350,
    description: "Smart QR and NFC luggage tags that help finders contact you if your bag gets lost.",
    variants: [
      {
        name: "Pack of 2",
        value: "pack-of-2",
        images: [
          "/src/assets/images/safety_tags/luggage/Blinq Travel Tags on Textured Wood.png"
        ]
      }
    ],
    features: [
      "Pack of 2 or 3 smart luggage tags",
      "NFC chip and QR code on both sides",
      "Travel profile with bag photos",
      "Scan-location alerts",
      "One-time purchase"
    ]
  },

  // child safety
  {
    id: "child-safety-tags",
    slug: "child-safety-tags",
    name: "Child Safety QR Tags",
    category: "Family Safety Tags",
    price: 599,
    originalPrice: 849,
    saving: 250,
    description: "Clip-on QR and NFC tags for school bags, tiffins and water bottles, linked to your child's safety profile.",
    variants: [
      {
        name: "Pack of 2",
        value: "pack-of-2",
        images: [
          "/src/assets/images/safety_tags/family/I’m Safe Tag on Unicorn Backpack.png"
        ]
      }
    ],
    features: [
      "Pack of 2 or 3 child safety tags",
      "NFC and QR enabled",
      "Child photo and emergency contact profile",
      "Clip-on design for bags, tiffins and bottles",
      "One-time payment"
    ]
  }
];

export const getProductBySlug = (slug) =>
  products.find((product) => product.slug === slug);

export const getProductById = (id) =>
  products.find((product) => product.id === id);
