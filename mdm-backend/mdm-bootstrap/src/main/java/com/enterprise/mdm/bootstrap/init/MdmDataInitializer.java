package com.enterprise.mdm.bootstrap.init;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.enterprise.mdm.common.constant.MdmConstants;
import com.enterprise.mdm.common.util.CryptoService;
import com.enterprise.mdm.explorer.service.ExplorerService;
import com.enterprise.mdm.integration.entity.MdmImportBatch;
import com.enterprise.mdm.integration.entity.MdmMqConnector;
import com.enterprise.mdm.integration.entity.MdmPushTarget;
import com.enterprise.mdm.integration.entity.MdmSubscriptionView;
import com.enterprise.mdm.integration.mapper.MdmImportBatchMapper;
import com.enterprise.mdm.integration.mapper.MdmMqConnectorMapper;
import com.enterprise.mdm.integration.mapper.MdmPushTargetMapper;
import com.enterprise.mdm.integration.mapper.MdmSubscriptionViewMapper;
import com.enterprise.mdm.integration.service.SubscriptionDbViewService;
import com.enterprise.mdm.modeling.dto.EntityDetailDto;
import com.enterprise.mdm.modeling.dto.ModelDetailDto;
import com.enterprise.mdm.modeling.entity.*;
import com.enterprise.mdm.modeling.mapper.MdmModelMapper;
import com.enterprise.mdm.modeling.service.DynamicDdlService;
import com.enterprise.mdm.modeling.service.ModelingService;
import com.enterprise.mdm.rule.entity.MdmBusinessRule;
import com.enterprise.mdm.rule.service.RuleEngineService;
import com.enterprise.mdm.system.entity.SysOrg;
import com.enterprise.mdm.system.entity.SysRole;
import com.enterprise.mdm.system.entity.SysUser;
import com.enterprise.mdm.system.service.SystemService;
import com.enterprise.mdm.version.entity.MdmModelVersion;
import com.enterprise.mdm.version.service.VersionService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

import java.io.File;
import java.math.BigDecimal;
import java.util.*;

@Slf4j
@Component
@RequiredArgsConstructor
public class MdmDataInitializer implements ApplicationRunner {

    private final MdmModelMapper modelMapper;
    private final ModelingService modelingService;
    private final DynamicDdlService ddlService;
    private final VersionService versionService;
    private final RuleEngineService ruleEngineService;
    private final ExplorerService explorerService;
    private final SystemService systemService;
    private final CryptoService cryptoService;
    private final MdmImportBatchMapper batchMapper;
    private final MdmSubscriptionViewMapper subViewMapper;
    private final MdmPushTargetMapper pushTargetMapper;
    private final MdmMqConnectorMapper mqConnectorMapper;
    private final SubscriptionDbViewService subscriptionDbViewService;
    private final JdbcTemplate jdbcTemplate;
    private final ObjectMapper objectMapper;

    @Value("${mdm.seed.enabled:true}")
    private boolean seedEnabled;

    @Value("${mdm.seed.product-json-path:../mdm-prototype/src/data/productData.json}")
    private String productJsonPath;

    @Value("${mdm.seed.accounts-json-path:../mdm-prototype/src/data/accountsData.json}")
    private String accountsJsonPath;

    @Override
    public void run(ApplicationArguments args) {
        if (!seedEnabled) return;
        Long count = modelMapper.selectCount(new LambdaQueryWrapper<>());
        if (count != null && count > 0) {
            log.info("MDM metadata already initialized ({} models). Checking sample records and security seed...", count);
            seedSampleRecords();
            ensureSecurityDefaultsSeeded();
            ensureSubscriptionDefaultsSeeded();
            return;
        }
        log.info("Initializing MDM metadata, dynamic physical tables, rules, versions, and sample records...");
        seedModelsAndEntities();
        seedVersionsAndFlags();
        seedSampleRecords();
        seedBusinessRules();
        seedIntegrationAndSystem();
        ensureSecurityDefaultsSeeded();
        ensureSubscriptionDefaultsSeeded();
        log.info("MDM initial seed completed successfully.");
    }

    private void seedModelsAndEntities() {
        // 1. Product Model
        MdmModel prd = new MdmModel();
        prd.setModelKey("Product");
        prd.setName("Product");
        prd.setCnName("产品主数据模型 (Product)");
        prd.setDescription("覆盖制造与供应链全生命周期的产品主数据、分类层级及域字典规范");
        prd.setLogRetentionDays(30);
        modelingService.createModel(prd);

        modelingService.createOrSyncEntity("Product", buildEntity("Product", "产品明细 (Product)", "mdm_product_product", "Main", true,
                List.of(
                        attr("Code", "产品编码", "free", "String", null, true, true, "基本信息", "none"),
                        attr("Name", "产品名称", "free", "String", null, false, true, "基本信息", "none"),
                        attr("ProductSubCategory", "产品子类", "domain", "DomainRef", "ProductSubCategory", false, true, "基本信息", "none"),
                        attr("ProductLine", "产品线", "domain", "DomainRef", "ProductLine", false, false, "基本信息", "none"),
                        attr("Color", "颜色", "domain", "DomainRef", "Color", false, false, "业务属性", "none"),
                        attr("Class", "产品等级", "domain", "DomainRef", "Class", false, false, "业务属性", "none"),
                        attr("Style", "款式", "domain", "DomainRef", "Style", false, false, "业务属性", "none"),
                        attr("Country", "原产国", "domain", "DomainRef", "Country", false, false, "业务属性", "none"),
                        attr("StandardCost", "标准成本", "free", "Number", null, false, false, "业务属性", "amount", "SENSITIVE", false),
                        attr("MSRP", "建议零售价 (MSRP)", "free", "Number", null, false, false, "业务属性", "none"),
                        attr("SafetyStockLevel", "安全库存", "free", "Number", null, false, true, "业务属性", "none"),
                        attr("ReorderPoint", "重订购点", "free", "Number", null, false, false, "业务属性", "none"),
                        attr("DaysToManufacture", "生产天数", "free", "Number", null, false, false, "扩展属性", "none"),
                        attr("SellStartDate", "销售起始日", "free", "Date", null, false, false, "扩展属性", "none"),
                        attr("SellEndDate", "销售失效日", "free", "Date", null, false, false, "扩展属性", "none"),
                        attr("MSRPCurrencyCode", "零售币种", "domain", "DomainRef", "Currency", false, false, "扩展属性", "none"),
                        attr("FinishedGoodIndicator", "产成品标识", "domain", "DomainRef", "YesNoIndicator", false, false, "扩展属性", "none"),
                        attr("DocumentationURL", "规格说明书附件", "file", "File", null, false, false, "扩展属性", "none")
                )));

        modelingService.createOrSyncEntity("Product", buildEntity("ProductCategory", "产品大类 (ProductCategory)", "mdm_product_productcategory", "Domain", true,
                List.of(
                        attr("Code", "大类编码", "free", "String", null, true, true, "基本信息", "none"),
                        attr("Name", "大类名称", "free", "String", null, false, true, "基本信息", "none"),
                        attr("ProductGroup", "所属产品组", "domain", "DomainRef", "ProductGroup", false, false, "业务属性", "none")
                )));

        modelingService.createOrSyncEntity("Product", buildEntity("ProductSubCategory", "产品子类 (ProductSubCategory)", "mdm_product_productsubcategory", "Domain", true,
                List.of(
                        attr("Code", "子类编码", "free", "String", null, true, true, "基本信息", "none"),
                        attr("Name", "子类名称", "free", "String", null, false, true, "基本信息", "none"),
                        attr("ProductCategory", "所属大类", "domain", "DomainRef", "ProductCategory", false, true, "业务属性", "none")
                )));

        for (String[] dom : List.of(
                new String[]{"Color", "颜色字典 (Color)", "mdm_product_color"},
                new String[]{"Style", "款式字典 (Style)", "mdm_product_style"},
                new String[]{"Class", "产品等级 (Class)", "mdm_product_class"},
                new String[]{"Country", "国家/地区 (Country)", "mdm_product_country"},
                new String[]{"Currency", "货币代码 (Currency)", "mdm_product_currency"},
                new String[]{"UnitOfMeasure", "计量单位 (UnitOfMeasure)", "mdm_product_unitofmeasure"},
                new String[]{"ProductLine", "产品线 (ProductLine)", "mdm_product_productline"},
                new String[]{"YesNoIndicator", "是否标识 (YesNoIndicator)", "mdm_product_yesnoindicator"}
        )) {
            modelingService.createOrSyncEntity("Product", buildEntity(dom[0], dom[1], dom[2], "Domain", true, List.of()));
        }

        // Derived hierarchies for Product
        ModelDetailDto.DerivedHierarchyDto dhCat = new ModelDetailDto.DerivedHierarchyDto();
        dhCat.setId("dh_prd_cat");
        dhCat.setCode("DH_PRD_CATEGORY");
        dhCat.setName("产品三级分类派生层级");
        dhCat.setDescription("基于大类 -> 子类 -> 核心产品明细外键关系派生的企业标准三级产品分类树");
        dhCat.setAnchorNullRecursions(true);
        dhCat.setLevels(List.of(
                level(1, "ProductCategory", null, "产品大类"),
                level(2, "ProductSubCategory", "ProductCategory", "产品子类"),
                level(3, "Product", "ProductSubCategory", "产品明细")
        ));
        modelingService.saveDerivedHierarchy("Product", dhCat);

        // Collections
        MdmCollection colAsian = new MdmCollection();
        colAsian.setId("col_country_asian");
        colAsian.setModelKey("Product");
        colAsian.setEntityKey("Country");
        colAsian.setCode("1");
        colAsian.setName("Asian");
        colAsian.setDescription("亚太核心运营国家地区集合");
        colAsian.setOwner("张明远");
        MdmCollectionMember m1 = new MdmCollectionMember();
        m1.setMemberCode("CN");
        m1.setMemberName("China");
        m1.setChildType(1);
        m1.setWeight(BigDecimal.ZERO);
        m1.setSortOrder(1);
        modelingService.saveCollection(colAsian, List.of(m1));

        // 2. Accounts Model
        MdmModel acc = new MdmModel();
        acc.setModelKey("Accounts");
        acc.setName("Accounts");
        acc.setCnName("财务会计科目模型 (Accounts)");
        acc.setDescription("集团统一财务会计科目体系，支持多级财务报表派生汇总与借贷方向校验");
        acc.setLogRetentionDays(180);
        modelingService.createModel(acc);

        modelingService.createOrSyncEntity("Accounts", buildEntity("ChartOfAccounts", "会计科目 (ChartOfAccounts)", "mdm_accounts_chartofaccounts", "Main", true,
                List.of(
                        attr("Code", "科目编码", "free", "String", null, true, true, "基本信息", "none"),
                        attr("Name", "科目名称", "free", "String", null, false, true, "基本信息", "none"),
                        attr("LineItemDetail", "报表细项", "domain", "DomainRef", "LineItemDetail", false, true, "基本信息", "none"),
                        attr("AccountType", "科目属性", "domain", "DomainRef", "AccountType", false, true, "业务属性", "none"),
                        attr("DebitCreditInd", "借贷方向", "domain", "DomainRef", "DebitCredit", false, true, "业务属性", "none"),
                        attr("Operator", "汇总运算符", "domain", "DomainRef", "Operator", false, true, "业务属性", "none"),
                        attr("ChartOfAccountsType", "科目分类号段", "domain", "DomainRef", "ChartOfAccountsType", false, false, "扩展属性", "none")
                )));

        for (String[] dom : List.of(
                new String[]{"Class", "科目大类 (Class)", "mdm_accounts_class"},
                new String[]{"SubClass", "科目子类 (SubClass)", "mdm_accounts_subclass"},
                new String[]{"Group", "科目组 (Group)", "mdm_accounts_group"},
                new String[]{"LineItem", "报表项目 (LineItem)", "mdm_accounts_lineitem"},
                new String[]{"LineItemDetail", "明细项目 (LineItemDetail)", "mdm_accounts_lineitemdetail"},
                new String[]{"AccountType", "科目属性 (AccountType)", "mdm_accounts_accounttype"},
                new String[]{"DebitCredit", "借贷方向 (DebitCredit)", "mdm_accounts_debitcredit"},
                new String[]{"Operator", "汇总运算符 (Operator)", "mdm_accounts_operator"},
                new String[]{"ChartOfAccountsType", "科目号段 (ChartOfAccountsType)", "mdm_accounts_chartofaccountstype"}
        )) {
            modelingService.createOrSyncEntity("Accounts", buildEntity(dom[0], dom[1], dom[2], "Domain", true, List.of()));
        }
    }

    private void seedVersionsAndFlags() {
        MdmModelVersion pv1 = new MdmModelVersion();
        pv1.setId("prd-v1");
        pv1.setModelKey("Product");
        pv1.setName("VERSION_1");
        pv1.setDescription("2026 年度生产运营主版本（持续维护中）");
        pv1.setCreatedAt("2026-01-05 09:00");
        pv1.setCreatedBy("张明远 (数据治理负责人)");
        versionService.createVersion(pv1);
        versionService.bindFlag("Product", "Current", "prd-v1", "生产下游 ERP/WMS 默认消费版本", "张明远");

        MdmModelVersion av1 = new MdmModelVersion();
        av1.setId("acc-v1");
        av1.setModelKey("Accounts");
        av1.setName("VERSION_1");
        av1.setDescription("2026 集团合并报表新准则科目体系（维护中）");
        av1.setCreatedAt("2026-01-02 10:15");
        av1.setCreatedBy("王建国 (集团财务总监)");
        versionService.createVersion(av1);
        versionService.bindFlag("Accounts", "Current", "acc-v1", "财务总账与合并报表系统实时订阅基准", "王建国");
    }

    private void seedSampleRecords() {
        loadJsonDataset("Product", "prd-v1", productJsonPath);
        loadJsonDataset("Accounts", "acc-v1", accountsJsonPath);
        explorerService.refreshVersionRecordCount("Product", "prd-v1");
        explorerService.refreshVersionRecordCount("Accounts", "acc-v1");
    }

    private void loadJsonDataset(String modelKey, String versionId, String path) {
        File file = new File(path);
        if (!file.exists()) {
            file = new File("../" + path);
        }
        if (!file.exists()) {
            log.warn("Seed JSON file not found at {}, skipping data load.", file.getAbsolutePath());
            return;
        }
        try {
            Map<String, List<Map<String, Object>>> dataMap = objectMapper.readValue(file, new TypeReference<>() {});
            for (Map.Entry<String, List<Map<String, Object>>> entry : dataMap.entrySet()) {
                String entityKey = entry.getKey();
                EntityDetailDto entity;
                try {
                    entity = modelingService.getEntityDetail(modelKey, entityKey);
                } catch (Exception e) {
                    continue;
                }
                String table = entity.getTableName();
                List<Map<String, Object>> rows = entry.getValue();
                if (rows == null) continue;

                int idx = 0;
                for (Map<String, Object> r : rows) {
                    idx++;
                    String muid = r.get(MdmConstants.FIELD_MEMBER_MUID) != null
                            ? String.valueOf(r.get(MdmConstants.FIELD_MEMBER_MUID))
                            : entityKey + "-muid-" + idx;
                    String code = String.valueOf(r.getOrDefault("Code", entityKey + "-" + idx));
                    String name = String.valueOf(r.getOrDefault("Name", "未命名-" + idx));
                    String valStatus = r.get(MdmConstants.FIELD_VALIDATION_STATUS) != null
                            ? String.valueOf(r.get(MdmConstants.FIELD_VALIDATION_STATUS)) : MdmConstants.VAL_SUCCEEDED;
                    String inStatus = r.get(MdmConstants.FIELD_INPUT_STATUS) != null
                            ? String.valueOf(r.get(MdmConstants.FIELD_INPUT_STATUS)) : MdmConstants.INPUT_PUBLISHED;
                    long revId = r.get(MdmConstants.FIELD_REVISION_ID) instanceof Number n ? n.longValue() : 50000L + idx;

                    List<String> cols = new ArrayList<>(List.of(
                            "muid", "version_id", "code", "name", "member_type",
                            "validation_status", "input_status", "revision_id", "is_deleted"
                    ));
                    List<String> ph = new ArrayList<>(List.of("?", "?", "?", "?", "'Leaf'", "?", "?", "?", "FALSE"));
                    List<Object> vals = new ArrayList<>(List.of(muid, versionId, code, name, valStatus, inStatus, revId));

                    for (MdmAttribute attr : entity.getAttributes()) {
                        String col = ddlService.resolveColumnName(attr);
                        if (ddlService.isSystemReservedColumn(col)) continue;
                        if (r.containsKey(attr.getName()) && r.get(attr.getName()) != null) {
                            Object v = r.get(attr.getName());
                            if (Boolean.TRUE.equals(attr.getEncrypted())) {
                                String plainStr = String.valueOf(v);
                                cols.add(col);
                                ph.add("?");
                                vals.add(plainStr.isBlank() ? null : cryptoService.encrypt(plainStr));
                                cols.add(ddlService.resolveBlindIndexColumnName(attr));
                                ph.add("?");
                                vals.add(plainStr.isBlank() ? null : cryptoService.blindIndex(plainStr));
                            } else {
                                cols.add(col);
                                ph.add("?");
                                if ("Number".equalsIgnoreCase(attr.getDataType())) {
                                    String s = String.valueOf(v).trim();
                                    vals.add(s.isEmpty() ? null : new BigDecimal(s));
                                } else {
                                    vals.add(String.valueOf(v));
                                }
                            }
                        }
                    }

                    jdbcTemplate.update(
                            "INSERT INTO " + table + " (" + String.join(", ", cols) + ") VALUES (" + String.join(", ", ph) + ") ON CONFLICT (version_id, code) DO NOTHING",
                            vals.toArray()
                    );
                }
                log.info("Loaded {} records into {}.{} ({})", rows.size(), modelKey, entityKey, table);
            }
        } catch (Exception e) {
            log.warn("Failed to load seed JSON {}: {}", path, e.getMessage());
        }
    }

    private void seedBusinessRules() {
        MdmBusinessRule r1 = new MdmBusinessRule();
        r1.setId("BR-PRD-001");
        r1.setModelKey("Product");
        r1.setEntityKey("Product");
        r1.setName("产成品安全库存与建议零售价联动必填");
        r1.setPriority(1);
        r1.setTriggerTiming("BEFORE_SAVE");
        r1.setDimension("completeness");
        r1.setPattern("CONDITIONAL_LOGIC");
        r1.setGranularity("cross-attribute");
        r1.setConditionField("FinishedGoodIndicator");
        r1.setConditionOp("==");
        r1.setConditionValue("Y {Yes}");
        r1.setActionType("REQUIRE");
        r1.setActionField("SafetyStockLevel");
        r1.setActionFields("[\"SafetyStockLevel\",\"MSRP\"]");
        r1.setActionMessage("产成品必须同时维护大于 0 的安全库存 (SafetyStockLevel) 与建议零售价 (MSRP)");
        r1.setEnabled(true);
        r1.setStatus("Published");
        ruleEngineService.saveRule(r1);

        MdmBusinessRule r2 = new MdmBusinessRule();
        r2.setId("BR-PRD-002");
        r2.setModelKey("Product");
        r2.setEntityKey("Product");
        r2.setName("重订购点不得高于安全库存正向断言");
        r2.setPriority(2);
        r2.setTriggerTiming("BEFORE_SAVE");
        r2.setDimension("accuracy");
        r2.setPattern("CONDITIONAL_LOGIC");
        r2.setGranularity("cross-attribute");
        r2.setActionType("ASSERT");
        r2.setActionField("ReorderPoint");
        r2.setConditionalAssertion("{\"leftField\":\"ReorderPoint\",\"operator\":\"<=\",\"rightSource\":\"field\",\"rightValue\":\"SafetyStockLevel\"}");
        r2.setActionMessage("重订购点 (ReorderPoint) 必须小于等于安全库存 (SafetyStockLevel)，防止补货水位倒挂");
        r2.setEnabled(true);
        r2.setStatus("Published");
        ruleEngineService.saveRule(r2);

        MdmBusinessRule r3 = new MdmBusinessRule();
        r3.setId("BR-PRD-006");
        r3.setModelKey("Product");
        r3.setEntityKey("Product");
        r3.setName("产品编码自动去空格并转大写清洗");
        r3.setPriority(1);
        r3.setTriggerTiming("BEFORE_SAVE");
        r3.setDimension("auto_fill");
        r3.setPattern("AUTO_FILL");
        r3.setGranularity("single-attribute");
        r3.setActionType("SET_DEFAULT");
        r3.setActionField("Code");
        r3.setAutoFillConfig("{\"targetField\":\"Code\",\"strategy\":\"TRIM_UPPER\"}");
        r3.setActionMessage("系统已自动去除产品编码首尾空格并规整为大写标准格式");
        r3.setEnabled(true);
        r3.setStatus("Published");
        ruleEngineService.saveRule(r3);
    }

    private void seedIntegrationAndSystem() {
        MdmImportBatch b1 = new MdmImportBatch();
        b1.setId("b-1");
        b1.setBatchNo("IMP-20261206-001");
        b1.setModelKey("Product");
        b1.setVersionId("prd-v1");
        b1.setImportMethod("STAGING");
        b1.setSourceSystem("SAP");
        b1.setTargetEntity("Product");
        b1.setStagingTableName("stg_product_product");
        b1.setTotalCount(320);
        b1.setSuccessCount(314);
        b1.setErrorCount(6);
        b1.setStatus("HAS_ERRORS");
        b1.setCreatedBy("SAP_RFC_BOT");
        b1.setCreatedAt("2026-12-06 08:30:00");
        batchMapper.insert(b1);

        MdmSubscriptionView sv1 = new MdmSubscriptionView();
        sv1.setId("sub-1");
        sv1.setName("ERP 生产物料标准视图");
        sv1.setViewCode("vw_mdm_prd_erp_active");
        sv1.setModelKey("Product");
        sv1.setEntityKey("Product");
        sv1.setVersionFlag("Current");
        sv1.setFields("[\"Code\",\"Name\",\"ProductSubCategory\",\"Color\",\"SafetyStockLevel\",\"ReorderPoint\",\"StandardCost\",\"MSRP\"]");
        sv1.setRowFilter("isDeleted = false AND $ValidationStatus$ = '验证成功'");
        sv1.setMaskedFields("[\"StandardCost\"]");
        sv1.setSubscribers("[\"SAP S/4HANA ERP\",\"WMS 仓储系统\"]");
        sv1.setStatus("Active");
        sv1.setUpdatedAt("2026-12-04 09:40");
        subViewMapper.insert(sv1);

        MdmPushTarget pt1 = new MdmPushTarget();
        pt1.setId("pt-1");
        pt1.setName("SAP S/4HANA 生产库");
        pt1.setSystemType("ERP");
        pt1.setProtocol("Webhook API");
        pt1.setEndpoint("https://erp-gw.corp.internal/api/v2/mdm/product-sync");
        pt1.setViewCode("vw_mdm_prd_erp_active");
        pt1.setFrequency("实时推送");
        pt1.setLastStatus("SUCCESS");
        pt1.setLastPushTime("2026-12-06 16:45:12");
        pt1.setLastCount(505);
        pushTargetMapper.insert(pt1);

        // Orgs
        SysOrg root = new SysOrg();
        root.setKey("org-root");
        root.setTitle("华辰数科控股集团");
        root.setCode("GRP-001");
        root.setOrgType("集团");
        root.setLeader("周志远");
        root.setMemberCount(1280);
        root.setSortOrder(1);
        systemService.saveOrg(root);

        SysOrg dg = new SysOrg();
        dg.setKey("org-dg");
        dg.setParentKey("org-root");
        dg.setTitle("集团数据治理与信息中心");
        dg.setCode("DEPT-DG");
        dg.setOrgType("事业部");
        dg.setLeader("张明远");
        dg.setMemberCount(68);
        dg.setSortOrder(2);
        systemService.saveOrg(dg);

        // Roles
        SysRole adminRole = new SysRole();
        adminRole.setId("role-admin");
        adminRole.setName("超级管理员 (MDM Admin)");
        adminRole.setCode("ROLE_SUPER_ADMIN");
        adminRole.setDescription("拥有全部模型建模、版本封版、集成发布与系统安全管理权限");
        adminRole.setMenuPerms("[\"explorer\",\"modeling\",\"integration\",\"version\",\"system\"]");
        adminRole.setButtonPerms("[\"create\",\"edit\",\"delete\",\"approve\",\"export\",\"commit_version\",\"unmask_view\",\"unmask_all\"]");
        adminRole.setEntityPerms("{\"Product\":{\"access\":\"READ_WRITE\",\"maskedAttrs\":[]},\"ChartOfAccounts\":{\"access\":\"READ_WRITE\",\"maskedAttrs\":[]}}");
        adminRole.setRowFilterRule("ALL_ROWS");
        systemService.saveRole(adminRole);

        // Admin User (password: admin123)
        SysUser admin = new SysUser();
        admin.setId("u1");
        admin.setUsername("admin");
        admin.setDisplayName("张明远 (系统管理员)");
        admin.setEmail("admin@huachen.cn");
        admin.setOrgKey("org-dg");
        admin.setRoleIds("[\"role-admin\"]");
        admin.setStatus("ACTIVE");
        systemService.saveUser(admin, "admin123");
    }

    /**
     * 幂等确保数据安全分级示例、多角色（含脱敏/单次揭秘权限差异）与多用户已初始化，便于存量数据库平滑升级与前端切换体验
     */
    private void ensureSecurityDefaultsSeeded() {
        try {
            // 确保 Product.StandardCost 升级为 L3 敏感 (SENSITIVE) + amount 脱敏规则
            jdbcTemplate.update(
                    "UPDATE mdm_attribute SET security_level = 'SENSITIVE', mask_rule = 'amount' " +
                            "WHERE name = 'StandardCost' AND (security_level IS NULL OR security_level = 'PUBLIC')"
            );

            // 确保更多组织节点存在
            Map<String, SysOrg> existingOrgs = new HashMap<>();
            collectOrgs(systemService.getOrgTree(), existingOrgs);
            if (!existingOrgs.containsKey("org-mdm")) {
                SysOrg mdm = new SysOrg();
                mdm.setKey("org-mdm");
                mdm.setParentKey("org-dg");
                mdm.setTitle("主数据管理部 (MDM)");
                mdm.setCode("SEC-MDM");
                mdm.setOrgType("部门");
                mdm.setLeader("李思琪");
                mdm.setMemberCount(18);
                mdm.setSortOrder(3);
                systemService.saveOrg(mdm);
            }
            if (!existingOrgs.containsKey("org-fin")) {
                SysOrg fin = new SysOrg();
                fin.setKey("org-fin");
                fin.setParentKey("org-root");
                fin.setTitle("集团财务共享中心");
                fin.setCode("DEPT-FIN");
                fin.setOrgType("事业部");
                fin.setLeader("王建国");
                fin.setMemberCount(145);
                fin.setSortOrder(4);
                systemService.saveOrg(fin);
            }

            // 补齐多角色及按钮权限
            Map<String, SysRole> roleMap = new HashMap<>();
            for (SysRole r : systemService.listRoles()) {
                roleMap.put(r.getId(), r);
            }
            SysRole adminRole = roleMap.get("role-admin");
            if (adminRole != null && (adminRole.getButtonPerms() == null || !adminRole.getButtonPerms().contains("unmask_all"))) {
                adminRole.setButtonPerms("[\"create\",\"edit\",\"delete\",\"approve\",\"export\",\"commit_version\",\"unmask_view\",\"unmask_all\"]");
                systemService.saveRole(adminRole);
            }
            if (!roleMap.containsKey("role-steward")) {
                SysRole steward = new SysRole();
                steward.setId("role-steward");
                steward.setName("产品主数据专员 (Data Steward)");
                steward.setCode("ROLE_PRODUCT_STEWARD");
                steward.setDescription("负责产品主数据维护，标准成本字段默认脱敏，但具备单次揭秘审计权限 (unmask_view)");
                steward.setMenuPerms("[\"explorer\",\"integration\",\"version\"]");
                steward.setButtonPerms("[\"create\",\"edit\",\"export\",\"unmask_view\"]");
                steward.setEntityPerms("{\"Product\":{\"access\":\"READ_WRITE\",\"maskedAttrs\":[\"StandardCost\"]},\"ChartOfAccounts\":{\"access\":\"READ_ONLY\",\"maskedAttrs\":[]}}");
                steward.setRowFilterRule("ProductLine IN ('Mountain', 'Road', 'Touring', 'NA')");
                systemService.saveRole(steward);
            }
            if (!roleMap.containsKey("role-fin")) {
                SysRole finRole = new SysRole();
                finRole.setId("role-fin");
                finRole.setName("外部访客/受限审计员 (Restricted Auditor)");
                finRole.setCode("ROLE_FIN_AUDITOR");
                finRole.setDescription("对产品成本等敏感字段强制脱敏且无单次揭秘权限 (验证 403 拦截与防回写保护)");
                finRole.setMenuPerms("[\"explorer\",\"version\"]");
                finRole.setButtonPerms("[\"edit\",\"export\"]");
                finRole.setEntityPerms("{\"Product\":{\"access\":\"READ_ONLY\",\"maskedAttrs\":[\"StandardCost\"]},\"ChartOfAccounts\":{\"access\":\"READ_WRITE\",\"maskedAttrs\":[]}}");
                finRole.setRowFilterRule("ALL_ROWS");
                systemService.saveRole(finRole);
            }

            // 补齐多用户（均支持演示切换与 JWT 登录，默认密码 admin123）
            Set<String> existingUsernames = new HashSet<>();
            for (SysUser u : systemService.listUsers()) {
                existingUsernames.add(u.getUsername());
            }
            if (!existingUsernames.contains("lisiqi")) {
                SysUser u2 = new SysUser();
                u2.setId("u2");
                u2.setUsername("lisiqi");
                u2.setDisplayName("李思琪 (主数据专员)");
                u2.setEmail("lisiqi@huachen.cn");
                u2.setOrgKey("org-mdm");
                u2.setRoleIds("[\"role-steward\"]");
                u2.setStatus("ACTIVE");
                systemService.saveUser(u2, "admin123");
            }
            if (!existingUsernames.contains("wangjg")) {
                SysUser u3 = new SysUser();
                u3.setId("u3");
                u3.setUsername("wangjg");
                u3.setDisplayName("王建国 (受限审计员)");
                u3.setEmail("wangjg@huachen.cn");
                u3.setOrgKey("org-fin");
                u3.setRoleIds("[\"role-fin\"]");
                u3.setStatus("ACTIVE");
                systemService.saveUser(u3, "admin123");
            }
        } catch (Exception e) {
            log.warn("ensureSecurityDefaultsSeeded skipped: {}", e.getMessage());
        }
    }

    /**
     * 幂等补齐数据订阅与分发（V8）预置数据：Kafka 连接器、多格式订阅示例及 mdm_sub 实时视图
     */
    private void ensureSubscriptionDefaultsSeeded() {
        try {
            // 1. 预置 Apache Kafka 连接器
            if (mqConnectorMapper.selectById("mq-kafka-prod") == null) {
                MdmMqConnector kafka = new MdmMqConnector();
                kafka.setId("mq-kafka-prod");
                kafka.setName("生产 Kafka 主数据事件总线");
                kafka.setBrokerType("KAFKA");
                kafka.setEndpoints("kafka-01.corp.internal:9092,kafka-02.corp.internal:9092");
                kafka.setAuthType("SASL_SCRAM");
                kafka.setUsername("mdm_producer");
                kafka.setSecretEncrypted(cryptoService.encrypt("demo-kafka-scram-secret"));
                kafka.setSecretMasked("demo••••cret");
                kafka.setStatus("Active");
                kafka.setLastTestStatus("OK");
                kafka.setLastTestAt(java.time.LocalDateTime.now());
                kafka.setDescription("供 ERP / WMS / BI 订阅主数据变更事件的 Apache Kafka 生产集群");
                kafka.setCreatedAt(java.time.LocalDateTime.now());
                mqConnectorMapper.insert(kafka);
            }

            // 2. 升级 sub-1 补齐 V8 多协议配置（Web API + Kafka MQ + DB View）
            MdmSubscriptionView sv1 = subViewMapper.selectById("sub-1");
            if (sv1 != null && (sv1.getDbViewConfig() == null || sv1.getDbViewConfig().isBlank())) {
                sv1.setDescription("面向 SAP S/4HANA 与 WMS 仓储系统的现行生效物料快照，自动隐藏标准成本敏感字段");
                sv1.setVersionBindMode("FLAG");
                sv1.setObjectType("ENTITY");
                sv1.setFormat("LEAF_CURRENT");
                sv1.setFilterLogic("AND");
                sv1.setFilterConditions("[{\"id\":\"fc-1\",\"field\":\"$ValidationStatus$\",\"operator\":\"eq\",\"value\":\"验证成功\"}]");
                sv1.setProtocols("[\"WEB_API\",\"MQ\",\"DB_VIEW\"]");
                sv1.setMqConfig("{\"connectorId\":\"mq-kafka-prod\",\"topic\":\"mdm.product.erp.active\",\"keyStrategy\":\"ENTITY_CODE\",\"triggers\":[\"REALTIME_CHANGE\",\"VERSION_COMMIT\",\"MANUAL_REPLAY\"],\"maxRetries\":3}");
                sv1.setDbViewConfig("{\"schemaName\":\"mdm_sub\",\"viewName\":\"vw_mdm_prd_erp_active\",\"grantedDbRoles\":[\"etl_dw_reader\",\"erp_sync_ro\"],\"autoRebuildOnFlagSwitch\":true}");
                sv1.setCreatedBy("admin");
                subViewMapper.updateById(sv1);
                subscriptionDbViewService.syncDbViewForSubscription(sv1);
            }

            // 3. 预置 SCD2 拉链历史订阅示例
            if (subViewMapper.selectById("sub-2") == null) {
                MdmSubscriptionView sv2 = new MdmSubscriptionView();
                sv2.setId("sub-2");
                sv2.setName("数仓物料 SCD Type 2 拉链历史视图");
                sv2.setViewCode("vw_mdm_prd_dw_scd2");
                sv2.setDescription("按时间轴切分 ValidFrom / ValidTo / IsCurrent 有效期区间的物料维度拉链表");
                sv2.setModelKey("Product");
                sv2.setEntityKey("Product");
                sv2.setVersionBindMode("FLAG");
                sv2.setVersionFlag("Current");
                sv2.setObjectType("ENTITY");
                sv2.setFormat("LEAF_SCD2");
                sv2.setFields("[\"Code\",\"Name\",\"ProductSubCategory\",\"Color\",\"MSRP\"]");
                sv2.setFilterLogic("AND");
                sv2.setFilterConditions("[]");
                sv2.setMaskedFields("[]");
                sv2.setProtocols("[\"WEB_API\",\"DB_VIEW\"]");
                sv2.setDbViewConfig("{\"schemaName\":\"mdm_sub\",\"viewName\":\"vw_mdm_prd_dw_scd2\",\"grantedDbRoles\":[\"etl_dw_reader\",\"bi_readonly\"],\"autoRebuildOnFlagSwitch\":true}");
                sv2.setSubscribers("[\"企业数仓 ODS/DIM\"]");
                sv2.setStatus("Active");
                sv2.setCreatedBy("admin");
                sv2.setUpdatedAt("2026-12-06 10:15");
                subViewMapper.insert(sv2);
                subscriptionDbViewService.syncDbViewForSubscription(sv2);
            }

            // 4. 预置派生层级宽表订阅示例
            if (subViewMapper.selectById("sub-3") == null) {
                ModelDetailDto prdModel = modelingService.getModelDetail("Product");
                String dhId = (prdModel.getDerivedHierarchies() != null && !prdModel.getDerivedHierarchies().isEmpty())
                        ? prdModel.getDerivedHierarchies().get(0).getId() : null;
                if (dhId != null) {
                    MdmSubscriptionView sv3 = new MdmSubscriptionView();
                    sv3.setId("sub-3");
                    sv3.setName("BI 产品分类派生层级宽表");
                    sv3.setViewCode("vw_mdm_prd_dh_levels");
                    sv3.setDescription("大类 → 子类 → 产品横向展平宽表，供 BI 多维钻取分析");
                    sv3.setModelKey("Product");
                    sv3.setEntityKey("Product");
                    sv3.setHierarchyId(dhId);
                    sv3.setVersionBindMode("FLAG");
                    sv3.setVersionFlag("Current");
                    sv3.setObjectType("HIERARCHY");
                    sv3.setFormat("DERIVED_LEVELS");
                    sv3.setFields("[]");
                    sv3.setFilterLogic("AND");
                    sv3.setFilterConditions("[]");
                    sv3.setMaskedFields("[]");
                    sv3.setProtocols("[\"WEB_API\",\"DB_VIEW\"]");
                    sv3.setDbViewConfig("{\"schemaName\":\"mdm_sub\",\"viewName\":\"vw_mdm_prd_dh_levels\",\"grantedDbRoles\":[\"bi_readonly\"],\"autoRebuildOnFlagSwitch\":true}");
                    sv3.setSubscribers("[\"BI 经营分析平台\"]");
                    sv3.setStatus("Active");
                    sv3.setCreatedBy("admin");
                    sv3.setUpdatedAt("2026-12-06 11:20");
                    subViewMapper.insert(sv3);
                    subscriptionDbViewService.syncDbViewForSubscription(sv3);
                }
            }
        } catch (Exception e) {
            log.warn("ensureSubscriptionDefaultsSeeded skipped: {}", e.getMessage());
        }
    }

    private void collectOrgs(List<SysOrg> nodes, Map<String, SysOrg> out) {
        if (nodes == null) return;
        for (SysOrg n : nodes) {
            out.put(n.getKey(), n);
            collectOrgs(n.getChildren(), out);
        }
    }

    private EntityDetailDto buildEntity(String key, String cnName, String table, String type, boolean softDel, List<MdmAttribute> attrs) {
        EntityDetailDto e = new EntityDetailDto();
        e.setEntityKey(key);
        e.setName(key);
        e.setCnName(cnName);
        e.setTableName(table);
        e.setEntityType(type);
        e.setSoftDelete(true);
        e.setAuditLog(true);
        e.setAttributes(attrs);
        return e;
    }

    private MdmAttribute attr(String name, String label, String kind, String dataType, String domainEntity,
                              boolean pk, boolean required, String group, String maskRule) {
        return attr(name, label, kind, dataType, domainEntity, pk, required, group, maskRule, "PUBLIC", false);
    }

    private MdmAttribute attr(String name, String label, String kind, String dataType, String domainEntity,
                              boolean pk, boolean required, String group, String maskRule,
                              String securityLevel, boolean encrypted) {
        MdmAttribute a = new MdmAttribute();
        a.setName(name);
        a.setLabel(label);
        a.setKind(kind);
        a.setDataType(dataType);
        a.setDomainEntity(domainEntity);
        a.setIsPrimaryKey(pk);
        a.setIsUnique(pk);
        a.setRequired(required);
        a.setAttrGroup(group);
        a.setMaskRule(maskRule);
        a.setSecurityLevel(securityLevel);
        a.setEncrypted(encrypted);
        return a;
    }

    private MdmDerivedHierarchyLevel level(int lvl, String entityKey, String fkAttr, String displayName) {
        MdmDerivedHierarchyLevel l = new MdmDerivedHierarchyLevel();
        l.setLevelNo(lvl);
        l.setEntityKey(entityKey);
        l.setForeignKeyAttr(fkAttr);
        l.setDisplayName(displayName);
        return l;
    }
}
