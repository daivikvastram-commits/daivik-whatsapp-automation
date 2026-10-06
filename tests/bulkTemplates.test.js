const assert = require("node:assert/strict");
const test = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const CONSTANTS = require("../utils/constants");
const templateHelper = require("../utils/bulkTemplate");

function createSender() {
  const requests = [];
  const savedContacts = [];
  let savedCampaign;
  const db = {
    collection: () => ({
      add: async campaign => {
        savedCampaign = campaign;
        return { id: "campaign-test" };
      },
      doc: () => ({
        collection: () => ({ doc: () => ({}) }),
        update: async () => {}
      })
    }),
    batch: () => ({
      set: (ref, data) => savedContacts.push(data),
      commit: async () => {}
    })
  };
  const logger = { info() {}, warn() {}, error() {} };
  const module = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "..", "services", "bulkWhatsappService.js"), "utf8"),
    {
      module,
      process: { env: { WHATSAPP_ACCESS_TOKEN: "test", WHATSAPP_PHONE_NUMBER_ID: "123" } },
      require: name => {
        if (name === "axios") {
          return {
            post: async (url, payload) => {
              requests.push(payload);
              return { data: { messages: [{ id: "wamid.test" }] } };
            }
          };
        }
        if (name === "firebase-admin/firestore") return { getFirestore: () => db };
        if (name === "../utils/logger") return logger;
        if (name === "../utils/constants") return CONSTANTS;
        if (name === "../utils/bulkTemplate") return templateHelper;
        throw new Error(`Unexpected module: ${name}`);
      },
      setTimeout
    }
  );
  const sender = module.exports;
  sender.delay = async () => {};
  return { sender, requests, savedContacts, campaign: () => savedCampaign };
}

test("default and legacy Mata Rani sends keep the image-only payload", async () => {
  const { sender, requests } = createSender();
  await sender.sendMataRaniTemplate("7827284932", ["previously ignored"]);
  assert.equal(requests[0].template.name, "mata_rani_new_collections");
  assert.equal(requests[0].template.components.length, 1);
  assert.equal(requests[0].to, "917827284932");
});

test("Laddu Gopal uses its image, English language and supplied body values", async () => {
  const { sender, requests } = createSender();
  await sender.sendTemplateMessage("7827284932", ["Customer"], {
    templateName: "laddu_gopal_dress"
  });
  const template = requests[0].template;
  assert.equal(template.name, "laddu_gopal_dress");
  assert.equal(template.language.code, "en");
  assert.equal(template.components[0].parameters[0].image.link,
    process.env.LADDU_GOPAL_IMAGE_URL || CONSTANTS.WHATSAPP.LADDU_GOPAL_IMAGE_URL);
  assert.equal(template.components[1].parameters[0].text, "Customer");
});

test("queue preserves batch defaults and per-contact template overrides", async () => {
  const { sender, requests } = createSender();
  sender.addBatchToQueue([
    "7827284932",
    { phone: "9876543210", templateName: "mata_rani_new_collections" }
  ], { templateName: "laddu_gopal_dress", imageUrl: "https://example.com/laddu.jpg" });
  const results = await sender.processQueue();
  assert.equal(results.sent, 2);
  assert.equal(requests[0].template.name, "laddu_gopal_dress");
  assert.equal(requests[0].template.components[0].parameters[0].image.link,
    "https://example.com/laddu.jpg");
  assert.equal(requests[1].template.name, "mata_rani_new_collections");
});

test("invalid template or image rejects whole batch without partial enqueue", () => {
  const { sender } = createSender();
  assert.throws(() => sender.addBatchToQueue([
    "7827284932", { phone: "9876543210", templateName: "unknown" }
  ]), { status: 400 });
  assert.equal(sender.queue.length, 0);
  assert.throws(() => templateHelper.resolveTemplateOptions({ imageUrl: "http://example.com/a.jpg" }),
    { status: 400 });
  assert.throws(() => templateHelper.resolveTemplateOptions({ templateName: "" }), { status: 400 });
});

test("saved campaigns persist template selection and send it later", async () => {
  const { sender, savedContacts, requests, campaign } = createSender();
  await sender.saveCampaign("Laddu", ["7827284932"], {}, {
    templateName: "laddu_gopal_dress", imageUrl: "https://example.com/campaign.jpg"
  });
  assert.equal(campaign().templateName, "laddu_gopal_dress");
  assert.equal(savedContacts[0].templateName, "laddu_gopal_dress");
  sender.getCampaignDetails = async () => ({
    ...campaign(), contacts: savedContacts
  });
  await sender.sendCampaign("campaign-test");
  assert.equal(requests[0].template.name, "laddu_gopal_dress");
  assert.equal(requests[0].template.components[0].parameters[0].image.link,
    "https://example.com/campaign.jpg");
});

test("older campaigns without template metadata still send Mata Rani", async () => {
  const { sender, requests } = createSender();
  sender.getCampaignDetails = async () => ({
    status: "pending", contacts: [{ phone: "7827284932", bodyParams: [] }]
  });
  await sender.sendCampaign("old-campaign");
  assert.equal(requests[0].template.name, "mata_rani_new_collections");
});

test("test, bulk and campaign controllers forward the selected template", async () => {
  const calls = [];
  const sender = {
    sendTemplateMessage: async (phone, bodyParams, options) => {
      calls.push(options);
      return { success: true };
    },
    saveCampaign: async (name, contacts, metadata, options) => {
      calls.push(options);
      assert.equal(contacts[0].phone, "7827284932");
      return { campaignId: "campaign-test" };
    },
    addBatchToQueue: (contacts, options) => {
      calls.push(options);
      assert.equal(contacts[0].templateName, "laddu_gopal_dress");
      return { queueSize: 1 };
    },
    processQueue: async () => ({ sent: 1 })
  };
  const module = { exports: {} };
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, "..", "controllers", "bulkWhatsappController.js"), "utf8"),
    {
      module,
      require: name => {
        if (name === "../services/bulkWhatsappService") return sender;
        if (name === "../utils/logger") return { info() {}, error() {} };
        if (name === "../utils/constants") return CONSTANTS;
        if (name === "../utils/bulkTemplate") return templateHelper;
        throw new Error(`Unexpected module: ${name}`);
      }
    }
  );
  const controller = module.exports;
  const response = () => ({
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  });
  const options = { templateName: "laddu_gopal_dress", imageUrl: "https://example.com/a.jpg" };
  const single = response();
  await controller.testSend({ body: { phone: "7827284932", ...options } }, single);
  assert.equal(single.statusCode, 200);
  const bulk = response();
  await controller.sendBulkMessages({
    body: { contacts: ["7827284932"], ...options }
  }, bulk);
  assert.equal(bulk.statusCode, 202);
  const campaign = response();
  await controller.createCampaign({
    body: { name: "Laddu", contacts: [{ phone: "7827284932" }], ...options }
  }, campaign);
  assert.equal(campaign.statusCode, 201);
  assert.equal(calls.length, 3);
  calls.forEach(call => {
    assert.equal(call.templateName, options.templateName);
    assert.equal(call.imageUrl, options.imageUrl);
  });
  const invalid = response();
  await controller.sendBulkMessages({
    body: { contacts: ["7827284932"], templateName: "unsupported" }
  }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.equal(calls.length, 3);
});
