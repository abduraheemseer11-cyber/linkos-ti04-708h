include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-linkos
PKG_VERSION:=1.0.0
PKG_RELEASE:=1

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-linkos
  SECTION:=luci
  CATEGORY:=LuCI
  TITLE:=LinkOS web interface and UDP 10001 discovery
  DEPENDS:=+uhttpd +uhttpd-mod-ubus +rpcd +cgi-io +rpcd-mod-iwinfo +lldpd
endef

define Build/Compile
	$(TARGET_CC) $(TARGET_CFLAGS) $(TARGET_LDFLAGS) -o $(PKG_BUILD_DIR)/linkos-discoveryd ./src/discoveryd.c
endef

define Package/luci-app-linkos/install
	$(INSTALL_DIR) $(1)/usr/sbin $(1)/etc/init.d $(1)/www/linkos $(1)/usr/libexec/rpcd $(1)/usr/share/rpcd/acl.d
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/linkos-discoveryd $(1)/usr/sbin/
	$(INSTALL_BIN) ./root/etc/init.d/linkos-discoveryd $(1)/etc/init.d/
	$(INSTALL_BIN) ./root/usr/libexec/rpcd/linkos $(1)/usr/libexec/rpcd/
	$(INSTALL_DATA) ./root/usr/share/rpcd/acl.d/linkos.json $(1)/usr/share/rpcd/acl.d/
	$(INSTALL_DATA) ./htdocs/* $(1)/www/linkos/
endef

$(eval $(call BuildPackage,luci-app-linkos))
