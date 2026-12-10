export const example = `workspace "Atlas workspace" "Architecture of the Atlas order platform" {
  !identifiers hierarchical

  model {
    shopper = person "Customer" "Browses the catalog and places orders."
    payments = softwareSystem "Stripe" "Processes card payments." "External"

    atlas = softwareSystem "Atlas" "An online store and order platform." {
      web = container "Storefront" "The customer-facing catalog and checkout." "Next.js"
      api = container "Orders API" "Validates checkout, stores orders, and dispatches fulfillment jobs." "Kotlin · HTTP"
      orders = container "Orders database" "Stores orders and payment references." "PostgreSQL" {
        tags "Database"
      }
      queue = container "Fulfillment queue" "Buffers order events for asynchronous processing." "Redis"
      worker = container "Fulfillment worker" "Picks up orders and prepares shipments." "Node.js"
    }

    shopper -> atlas.web "Browses and orders"
    atlas.web -> atlas.api "Places orders" "HTTPS"
    atlas.api -> atlas.orders "Stores orders" "SQL"
    atlas.api -> payments "Charges card" "HTTPS"
    atlas.api -> atlas.queue "Publishes jobs"
    atlas.worker -> atlas.queue "Reads jobs"
  }

  views {
    container atlas "containers" {
      include *
      title "Container diagram"
      autoLayout lr
    }
    systemContext atlas "context" {
      include *
      title "System context"
      autoLayout lr
    }
    systemLandscape "landscape" {
      include *
      title "System landscape"
      autoLayout lr
    }
  }
}
`;
